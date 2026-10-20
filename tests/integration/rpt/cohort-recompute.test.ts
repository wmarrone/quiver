import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  orgUsesNonclinicalGrants,
  roleKeysForUser,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { ScheduledWorkItem } from '../../../apps/api/src/entities/ScheduledWorkItem'
import { User } from '../../../apps/api/src/entities/User'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import * as auditWriter from '../../../apps/api/src/services/audit/AuditLogWriter'
import {
  createCohortRecomputeApps,
  mysqlDuplicateKeyError,
} from '../../../apps/api/src/services/rpt/__tests__/cohortRecomputeTestApp'
import { EncryptedFieldService } from '../../../apps/api/src/services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../../apps/api/src/services/platformSettings/PlatformSettingsService'
import { COHORT_RECOMPUTE_ACTIONS } from '../../../apps/api/src/services/rpt/cohortRecomputeAudit'
import {
  setCohortRecomputeClockForTests,
  setCohortRenewSchedulerForTests,
} from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import { patientCohortComputationVersion } from '../../../apps/api/src/services/rpt/patientCohortComputationVersion'
import { SecretsLoader } from '../../../apps/api/src/services/secrets/SecretsLoader'
import {
  resetWorkQueueAcceptingForTests,
  runWorkQueueTick,
  shutdownWorkQueue,
} from '../../../apps/api/src/services/workQueue/runWorkQueueTick'
import {
  markWorkRunning,
  reclaimStaleRunningWork,
} from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import * as workQueue from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import { runScheduledWorkHandler } from '../../../apps/api/src/services/workQueue/scheduledWorkHandlers'
import { precomputeAllOrgs } from '../../../apps/api/src/services/vcp/precomputeVcpPlanner'
import type { Principal } from '../../../apps/api/src/types/principal'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { describeDb } from '../setup'

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
const noneScope = NONCLINICAL_SCOPE_BY_KEY.get('none')!.code

let clock = new Date('2026-06-01T12:00:00.000Z')
let current: Principal | undefined

const { app, otherApp, missingAuditApp, throwingAuditApp } = createCohortRecomputeApps(
  () => current,
)

async function enableFeature(orgId: number, featureKey: string): Promise<void> {
  const grant = new OrgFeatureGrant()
  grant.orgId = orgId
  grant.roleKey = 'practice_manager'
  grant.featureKey = featureKey as OrgFeatureGrant['featureKey']
  grant.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
}

async function makeOrg(name: string, withFeature: boolean): Promise<Org> {
  const org = new Org()
  org.name = name
  org.type = practiceType
  org.isHipaaCe = true
  org.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Org).save(org)
  if (withFeature) await enableFeature(saved.id, 'org-admin.locations.manage')
  return saved
}

async function makeUser(org: Org): Promise<User> {
  const user = new User()
  user.slug = generateSlug()
  user.email = `cohort-${generateSlug()}@example.com`
  user.firstName = 'Cohort'
  user.lastName = 'Admin'
  user.orgId = org.id
  user.isAdmin = true
  user.isProvider = false
  user.cognitoSub = null
  user.deactivatedAt = null
  user.lastLoginAt = null
  return AppDataSource.getRepository(User).save(user)
}

function principalFor(
  user: User,
  org: Org,
  scope: Principal['nonclinicalScope'],
  authn: Principal['authn'] = { method: 'session' },
): Principal {
  return testPrincipal({
    userId: user.id,
    orgId: org.id,
    orgSlug: org.slug,
    isAdmin: true,
    roleKeys: roleKeysForUser(org.type, true, false),
    orgType: org.type,
    effectiveOrgId: org.id,
    effectiveOrgSlug: org.slug,
    effectiveOrgType: org.type,
    nonclinicalScope: scope,
    authn,
    actingAsUserId: null,
  })
}

async function auditRows(
  action: string,
  runSlug?: string,
): Promise<Array<Record<string, unknown>>> {
  const rows = (await AppDataSource.query(
    runSlug == null
      ? `SELECT action, resource_type AS resourceType, resource_id AS resourceId, details,
                actor_user_id AS actorUserId, acting_as_user_id AS actingAsUserId
         FROM audit_log WHERE action = ?`
      : `SELECT action, resource_type AS resourceType, resource_id AS resourceId, details,
                actor_user_id AS actorUserId, acting_as_user_id AS actingAsUserId
         FROM audit_log
         WHERE action = ? AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.runSlug')) = ?`,
    runSlug == null ? [action] : [action, runSlug],
  )) as Array<Record<string, unknown>>
  return rows
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>
  return (raw ?? {}) as Record<string, unknown>
}

function detailsOf(row: Record<string, unknown>): Record<string, unknown> {
  return asRecord(row.details)
}

async function memberCount(orgId: number): Promise<number> {
  const rows = (await AppDataSource.query(
    'SELECT COUNT(*) AS n FROM rpt_org_monthly_cohort_member WHERE org_id = ?',
    [orgId],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

async function workRow(slug: string): Promise<Record<string, unknown> | null> {
  const rows = (await AppDataSource.query(
    `SELECT slug, status, outcome, kind, payload_json AS payloadJson
     FROM scheduled_work_item WHERE slug = ?`,
    [slug],
  )) as Array<Record<string, unknown>>
  return rows[0] ?? null
}

async function postponeOtherWork(orgId: number): Promise<Array<{ id: number; availableAt: Date }>> {
  const rows = (await AppDataSource.query(
    `SELECT id, available_at AS availableAt FROM scheduled_work_item
     WHERE status = 'pending' AND org_id <> ?`,
    [orgId],
  )) as Array<{ id: number; availableAt: Date }>
  if (rows.length > 0) {
    await AppDataSource.query(
      `UPDATE scheduled_work_item SET available_at = ? WHERE status = 'pending' AND org_id <> ?`,
      [new Date('2099-01-01T00:00:00.000Z'), orgId],
    )
  }
  return rows
}

async function restoreOtherWork(rows: Array<{ id: number; availableAt: Date }>): Promise<void> {
  for (const row of rows) {
    await AppDataSource.query('UPDATE scheduled_work_item SET available_at = ? WHERE id = ?', [
      row.availableAt,
      row.id,
    ])
  }
}

async function tick(): Promise<void> {
  resetWorkQueueAcceptingForTests()
  await runWorkQueueTick({
    dataSource: AppDataSource,
    platformSettings: new PlatformSettingsService(AppDataSource),
    secrets: new SecretsLoader({ send: async () => ({ SecretString: '{}' }) } as never),
    encryptedFields: new EncryptedFieldService({
      kms: { send: async () => ({}) } as never,
      keyArn: 'test-key',
      env: 'test',
    }),
    holderId: `work-queue-${generateSlug()}`,
    now: () => new Date(clock.getTime()),
  })
}

describeDb('QVR-84 cohort recompute and appointment-type audit', () => {
  let org: Org
  let bareOrg: Org
  let foreignOrg: Org
  let admin: User
  let unitsUser: User
  let noneUser: User
  let bareUser: User
  let foreignUser: User
  let unrestricted: Principal
  let units: Principal
  let none: Principal
  let bare: Principal
  let foreign: Principal
  let appointmentSlug: string
  let appointmentId: number
  const previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID

  beforeAll(async () => {
    org = await makeOrg(`Cohort ${generateSlug()}`, true)
    bareOrg = await makeOrg(`Cohort bare ${generateSlug()}`, false)
    foreignOrg = await makeOrg(`Cohort foreign ${generateSlug()}`, true)
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(org.id)
    const ou = new OperatingUnit()
    ou.orgId = org.id
    ou.slug = generateSlug()
    ou.name = 'Only unit'
    ou.code = null
    ou.deactivatedAt = null
    await AppDataSource.getRepository(OperatingUnit).save(ou)
    admin = await makeUser(org)
    unitsUser = await makeUser(org)
    noneUser = await makeUser(org)
    bareUser = await makeUser(bareOrg)
    foreignUser = await makeUser(foreignOrg)
    await AppDataSource.getRepository(UserOrgMembership).save([
      AppDataSource.getRepository(UserOrgMembership).create({
        userId: admin.id,
        orgId: org.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: practiceScope,
        cdrEhrUserId: null,
        deactivatedAt: null,
      }),
      AppDataSource.getRepository(UserOrgMembership).create({
        userId: unitsUser.id,
        orgId: org.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: unitsScope,
        cdrEhrUserId: null,
        deactivatedAt: null,
      }),
      AppDataSource.getRepository(UserOrgMembership).create({
        userId: noneUser.id,
        orgId: org.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: noneScope,
        cdrEhrUserId: null,
        deactivatedAt: null,
      }),
    ])
    unrestricted = principalFor(admin, org, { kind: 'unrestricted' })
    units = principalFor(unitsUser, org, {
      kind: 'units',
      operatingUnitIds: [ou.id],
      operatingUnitSlugs: [ou.slug],
      locationIds: [],
    })
    none = principalFor(noneUser, org, { kind: 'none' })
    bare = principalFor(bareUser, bareOrg, { kind: 'unrestricted' })
    foreign = principalFor(foreignUser, foreignOrg, { kind: 'unrestricted' })

    const run = new CdrIngestionRun()
    run.orgId = org.id
    run.slug = generateSlug()
    run.importMechanism = 2
    run.sourceRef = 'cohort-test'
    run.startedAt = new Date()
    run.status = 'running'
    await AppDataSource.getRepository(CdrIngestionRun).save(run)
    const capture = new CdrSourceCapture()
    capture.orgId = org.id
    capture.slug = generateSlug()
    capture.firstRunId = run.id
    capture.lastRunId = run.id
    capture.ehrSystem = 1
    capture.ehrRecordKind = 'appointment_type'
    capture.ehrRecordId = generateSlug()
    capture.payloadHash = 'a'.repeat(64)
    capture.hashVersion = 1
    capture.rawPayload = { id: capture.ehrRecordId }
    capture.firstSeenAt = new Date()
    capture.lastSeenAt = new Date()
    await AppDataSource.getRepository(CdrSourceCapture).save(capture)
    const appointment = new CdrAppointmentType()
    appointment.orgId = org.id
    appointment.slug = generateSlug()
    appointment.sourceCaptureId = capture.id
    appointment.ehrSystem = 1
    appointment.ehrId = capture.ehrRecordId
    appointment.name = 'Eval'
    appointment.deactivatedAt = null
    const savedType = await AppDataSource.getRepository(CdrAppointmentType).save(appointment)
    appointmentSlug = savedType.slug
    appointmentId = savedType.id
  })

  afterAll(() => {
    if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
  })

  beforeEach(async () => {
    clock = new Date('2026-06-01T12:00:00.000Z')
    setCohortRecomputeClockForTests(() => new Date(clock.getTime()))
    setCohortRenewSchedulerForTests(() => () => {})
    resetWorkQueueAcceptingForTests()
    await AppDataSource.query('DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?, ?)', [
      org.id,
      bareOrg.id,
    ])
    await AppDataSource.query(
      `DELETE FROM scheduled_work_item WHERE org_id IN (?, ?) AND kind = 'rpt.patient_cohorts_recompute'`,
      [org.id, bareOrg.id],
    )
  })

  afterEach(() => {
    setCohortRecomputeClockForTests(null)
    setCohortRenewSchedulerForTests(null)
    vi.restoreAllMocks()
  })

  it('queues one org, refuses a second caller, and ignores body version', async () => {
    expect(orgUsesNonclinicalGrants(org.type)).toBe(true)
    const activeUnits = await AppDataSource.getRepository(OperatingUnit).count({
      where: { orgId: org.id },
    })
    expect(activeUnits).toBeGreaterThan(0)
    expect(units.nonclinicalScope.kind).toBe('units')
    expect(none.nonclinicalScope.kind).toBe('none')

    current = bare
    const missingFeature = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(missingFeature.status).toBe(403)

    current = units
    expect((await request(app).post('/api/rpt/patient-cohorts/recompute').send({})).status).toBe(
      403,
    )
    current = none
    expect((await request(app).post('/api/rpt/patient-cohorts/recompute').send({})).status).toBe(
      403,
    )

    current = principalFor(
      admin,
      org,
      { kind: 'unrestricted' },
      {
        method: 'assistant_bearer',
        grantId: 1,
        grantSlug: 'grant',
        oauthClientId: 'client',
        via: 'direct',
      },
    )
    const bearer = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(bearer.status).toBe(403)
    expect(await memberCount(org.id)).toBe(0)

    current = unrestricted
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02', version: 'ignored' })
    expect(accepted.status).toBe(202)
    expect(typeof accepted.body.slug).toBe('string')
    expect(accepted.body.slug).toHaveLength(24)
    expect(await memberCount(org.id)).toBe(0)
    const row = await workRow(accepted.body.slug as string)
    expect(row?.kind).toBe('rpt.patient_cohorts_recompute')
    const payload = asRecord(row?.payloadJson) as { newVersion: number; lockHolder: string }
    expect(payload.newVersion).toBe(patientCohortComputationVersion())
    const intents = await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, accepted.body.slug as string)
    expect(intents).toHaveLength(1)
    expect(intents[0]?.resourceType).toBe('rpt_org_monthly_cohort_materialized')
    expect(Number(intents[0]?.resourceId)).toBe(org.id)
    expect(detailsOf(intents[0]!).lockHolder).toBeUndefined()

    const conflict = await request(otherApp).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(conflict.status).toBe(409)
    expect(conflict.body.detail).toBe('A recompute is already running for this org.')
    expect(
      await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, accepted.body.slug as string),
    ).toHaveLength(1)

    const status = await request(app).get(
      `/api/rpt/patient-cohorts/recomputes/${accepted.body.slug as string}`,
    )
    expect(status.status).toBe(200)
    expect(status.body.status).toBe('pending')
    expect(status.body.lockHolder).toBeUndefined()

    current = foreign
    const foreignStatus = await request(app).get(
      `/api/rpt/patient-cohorts/recomputes/${accepted.body.slug as string}`,
    )
    expect(foreignStatus.status).toBe(404)
    current = unrestricted
  })

  it('fails the handoff when the pending lock expires before the worker renews', async () => {
    current = unrestricted
    const accepted = await request(app).post('/api/rpt/patient-cohorts/recompute').send({
      from: '2026-03',
      to: '2026-03',
    })
    expect(accepted.status).toBe(202)
    clock = new Date(clock.getTime() + 46 * 60 * 1000)
    const parked = await postponeOtherWork(org.id)
    try {
      await tick()
    } finally {
      await restoreOtherWork(parked)
    }
    const row = await workRow(accepted.body.slug as string)
    expect(row?.status).toBe('failed')
    expect(row?.outcome).toBe('lock_expired_before_start')
    expect(await memberCount(org.id)).toBe(0)
    const done = await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, accepted.body.slug as string)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).outcome).toBe('failed')
    expect(detailsOf(done[0]!).reason).toBe('lock_expired_before_start')
  })

  it('reports interrupted when this run no longer holds the lock', async () => {
    current = unrestricted
    const accepted = await request(app).post('/api/rpt/patient-cohorts/recompute').send({
      from: '2026-04',
      to: '2026-04',
    })
    const slug = accepted.body.slug as string
    await AppDataSource.query(
      `UPDATE scheduled_work_item SET status = 'running', holder = 'worker' WHERE slug = ?`,
      [slug],
    )
    clock = new Date(clock.getTime() + 46 * 60 * 1000)
    const derived = await request(app).get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(derived.body.status).toBe('interrupted')

    await AppDataSource.query(
      `UPDATE rpt_org_cohort_recompute_lock SET holder = 'someone-else', expires_at = ? WHERE org_id = ?`,
      [new Date(clock.getTime() + 5 * 60 * 1000), org.id],
    )
    const replaced = await request(app).get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(replaced.body.status).toBe('interrupted')
  })

  it('keeps one succeeded completion and reports interrupted after a crash', async () => {
    current = unrestricted
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-05', to: '2026-05' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    const pending = await workRow(slug)
    const payload = asRecord(pending?.payloadJson) as { lockHolder: string }
    const claimed = {
      id: Number(
        (
          (await AppDataSource.query('SELECT id FROM scheduled_work_item WHERE slug = ?', [
            slug,
          ])) as Array<{ id: number }>
        )[0]?.id,
      ),
      slug,
      orgId: org.id,
      kind: 'rpt.patient_cohorts_recompute' as const,
      payload,
      attempt: 0,
      requestedByUserId: admin.id,
    }
    expect(
      await markWorkRunning(AppDataSource, claimed, 'worker-crash', new Date(clock.getTime())),
    ).toBe(true)
    const result = await runScheduledWorkHandler(AppDataSource, claimed)
    expect(result.outcome).toBe('completed')
    const parked = await postponeOtherWork(org.id)
    try {
      await reclaimStaleRunningWork(AppDataSource, new Date(clock.getTime()))
    } finally {
      await restoreOtherWork(parked)
    }
    const row = await workRow(slug)
    expect(row?.status).toBe('interrupted')
    const done = await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, slug)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).outcome).toBe('succeeded')
    const derived = await request(app).get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(derived.body.status).toBe('interrupted')
    const successors = (await AppDataSource.query(
      `SELECT id FROM scheduled_work_item WHERE org_id = ? AND kind = ? AND status = 'pending'`,
      [org.id, 'rpt.patient_cohorts_recompute'],
    )) as unknown[]
    expect(successors).toHaveLength(0)
  })

  it('does not write a completion when takeover misses a running row', async () => {
    current = unrestricted
    const first = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(first.status).toBe(202)
    const slug = first.body.slug as string
    await AppDataSource.query(`UPDATE scheduled_work_item SET status = 'running' WHERE slug = ?`, [
      slug,
    ])
    clock = new Date(clock.getTime() + 46 * 60 * 1000)
    const second = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(second.status).toBe(202)
    expect(await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, slug)).toHaveLength(0)
    expect(second.body.slug).not.toBe(slug)
  })

  it('writes one failed completion when takeover replaces a pending row', async () => {
    current = unrestricted
    const first = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(first.status).toBe(202)
    clock = new Date(clock.getTime() + 46 * 60 * 1000)
    const second = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(second.status).toBe(202)
    const done = await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, first.body.slug as string)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).reason).toBe('lock_expired_before_start')
  })

  it('releases the new lock and records a failed completion when the insert collides', async () => {
    current = unrestricted
    clock = new Date(clock.getTime() + 46 * 60 * 1000)
    const dup = mysqlDuplicateKeyError()
    vi.spyOn(workQueue, 'insertCohortRecomputeWork').mockRejectedValueOnce(dup)
    const response = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(response.status).toBe(409)
    const locks = (await AppDataSource.query(
      'SELECT holder FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
      [org.id],
    )) as unknown[]
    expect(locks).toHaveLength(0)
  })

  it('retries a failed completion insert and fails closed when both attempts throw', async () => {
    current = unrestricted
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-01' })
    expect(accepted.status).toBe(202)
    const real = auditWriter.appendAuditEvent
    let failures = 0
    vi.spyOn(auditWriter, 'appendAuditEvent').mockImplementation(async (dataSource, event) => {
      if (event.action === COHORT_RECOMPUTE_ACTIONS.completed && failures < 1) {
        failures += 1
        throw new Error('completion down')
      }
      return real(dataSource, event)
    })
    const parked = await postponeOtherWork(org.id)
    try {
      await tick()
    } finally {
      await restoreOtherWork(parked)
    }
    expect(failures).toBe(1)
    const row = await workRow(accepted.body.slug as string)
    expect(row?.status).toBe('succeeded')
    expect(
      await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, accepted.body.slug as string),
    ).toHaveLength(1)

    const again = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-02', to: '2026-02' })
    expect(again.status).toBe(202)
    vi.spyOn(auditWriter, 'appendAuditEvent').mockImplementation(async (dataSource, event) => {
      if (event.action === COHORT_RECOMPUTE_ACTIONS.completed) throw new Error('completion down')
      return real(dataSource, event)
    })
    const parkedAgain = await postponeOtherWork(org.id)
    try {
      await tick()
    } finally {
      await restoreOtherWork(parkedAgain)
    }
    const failed = await workRow(again.body.slug as string)
    expect(failed?.status).toBe('failed')
    expect(failed?.outcome).toBe('completion_audit_failed')
    expect(
      await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, again.body.slug as string),
    ).toHaveLength(0)
  })

  it('aborts the month when the in-transaction fence loses the holder', async () => {
    current = unrestricted
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02' })
    const slug = accepted.body.slug as string
    const pending = await workRow(slug)
    const payload = asRecord(pending?.payloadJson)
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 1`,
      [org.id],
    )
    let advanced = false
    const result = await runScheduledWorkHandler(
      AppDataSource,
      {
        id: Number(
          (
            (await AppDataSource.query('SELECT id FROM scheduled_work_item WHERE slug = ?', [
              slug,
            ])) as Array<{ id: number }>
          )[0]?.id,
        ),
        slug,
        orgId: org.id,
        kind: 'rpt.patient_cohorts_recompute',
        payload,
        attempt: 0,
        requestedByUserId: admin.id,
      },
      () => {
        if (advanced) return
        advanced = true
        clock = new Date(clock.getTime() + 6 * 60 * 1000)
      },
    )
    expect(result.outcome).toBe('cohort_lock_lost')
    const watermarks = (await AppDataSource.query(
      `SELECT id FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 1`,
      [org.id],
    )) as unknown[]
    expect(watermarks).toHaveLength(0)
  })

  it('skips the nightly snapshot when the cohort lock is held', async () => {
    current = unrestricted
    const accepted = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(accepted.status).toBe(202)
    const before = (await AppDataSource.query(
      'SELECT COUNT(*) AS n FROM rpt_org_planner_metric_snapshot WHERE org_id = ?',
      [org.id],
    )) as Array<{ n: number | string }>
    const result = await precomputeAllOrgs(AppDataSource, { orgIds: [org.id], dryRun: false })
    expect(result.results[0]?.cohortMonths).toBe(0)
    expect(result.results[0]?.snapshotCells).toBe(0)
    const after = (await AppDataSource.query(
      'SELECT COUNT(*) AS n FROM rpt_org_planner_metric_snapshot WHERE org_id = ?',
      [org.id],
    )) as Array<{ n: number | string }>
    expect(Number(after[0]?.n ?? 0)).toBe(Number(before[0]?.n ?? 0))
    const skips = (await AppDataSource.query(
      `SELECT id FROM audit_log WHERE action = ? AND effective_org_id = ?`,
      [COHORT_RECOMPUTE_ACTIONS.skipped, org.id],
    )) as unknown[]
    expect(skips.length).toBeGreaterThan(0)

    const dry = await precomputeAllOrgs(AppDataSource, { orgIds: [bareOrg.id], dryRun: true })
    expect(dry.dryRun).toBe(true)
    const dryLocks = (await AppDataSource.query(
      'SELECT org_id FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
      [bareOrg.id],
    )) as unknown[]
    expect(dryLocks).toHaveLength(0)
  })

  it('shuts down a cohort run without a successor row', async () => {
    current = unrestricted
    const accepted = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    const slug = accepted.body.slug as string
    const row = await workRow(slug)
    const payload = asRecord(row?.payloadJson) as { lockHolder: string }
    const claimed = {
      id: Number(
        (
          (await AppDataSource.query('SELECT id FROM scheduled_work_item WHERE slug = ?', [
            slug,
          ])) as Array<{ id: number }>
        )[0]?.id,
      ),
      slug,
      orgId: org.id,
      kind: 'rpt.patient_cohorts_recompute' as const,
      payload,
      attempt: 0,
      requestedByUserId: admin.id,
    }
    expect(
      await markWorkRunning(AppDataSource, claimed, 'worker-stop', new Date(clock.getTime())),
    ).toBe(true)
    await shutdownWorkQueue(AppDataSource, 'worker-stop')
    resetWorkQueueAcceptingForTests()
    const finished = await workRow(slug)
    expect(finished?.status).toBe('interrupted')
    expect(finished?.outcome).toBe('interrupted')
    const pending = (await AppDataSource.query(
      `SELECT id FROM scheduled_work_item WHERE org_id = ? AND kind = ? AND status = 'pending' AND slug = ?`,
      [org.id, 'rpt.patient_cohorts_recompute', slug],
    )) as unknown[]
    expect(pending).toHaveLength(0)
    const locks = (await AppDataSource.query(
      'SELECT holder FROM rpt_org_cohort_recompute_lock WHERE org_id = ? AND holder = ?',
      [org.id, payload.lockHolder],
    )) as unknown[]
    expect(locks).toHaveLength(0)
  })

  it('audits an appointment-type mapping before the write and refuses a narrow scope', async () => {
    current = units
    const denied = await request(app)
      .patch(`/api/cdr/appointment-types/${appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(denied.status).toBe(403)
    current = none
    expect(
      (
        await request(app)
          .patch(`/api/cdr/appointment-types/${appointmentSlug}`)
          .send({ quiverAppointmentTypeKey: 'testing' })
      ).status,
    ).toBe(403)

    current = unrestricted
    const missing = await request(missingAuditApp)
      .patch(`/api/cdr/appointment-types/${appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(missing.status).toBe(500)
    const unchanged = await AppDataSource.getRepository(CdrAppointmentType).findOneByOrFail({
      id: appointmentId,
    })
    expect(unchanged.quiverAppointmentTypeKey).toBeNull()

    const thrown = await request(throwingAuditApp)
      .patch(`/api/cdr/appointment-types/${appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(thrown.status).toBe(500)
    expect(
      (await AppDataSource.getRepository(CdrAppointmentType).findOneByOrFail({ id: appointmentId }))
        .quiverAppointmentTypeKey,
    ).toBeNull()

    const saved = await request(app)
      .patch(`/api/cdr/appointment-types/${appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(saved.status).toBe(200)
    const rows = await auditRows('cdr_appointment_type.update')
    const match = rows.filter((row) => Number(row.resourceId) === appointmentId)
    expect(match.length).toBeGreaterThan(0)
    expect(detailsOf(match[0]!).typeSlug).toBe(appointmentSlug)
    expect(
      (await AppDataSource.getRepository(CdrAppointmentType).findOneByOrFail({ id: appointmentId }))
        .quiverAppointmentTypeKey,
    ).toBe('testing')
  })

  it('does not queue a recompute when the audit writer is missing or throws', async () => {
    current = unrestricted
    const before = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM scheduled_work_item
        WHERE org_id = ? AND kind = 'rpt.patient_cohorts_recompute'`,
      [org.id],
    )) as Array<{ n: number | string }>
    const membersBefore = await memberCount(org.id)
    const missing = await request(missingAuditApp)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({})
    expect(missing.status).toBe(500)
    const thrown = await request(throwingAuditApp)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({})
    expect(thrown.status).not.toBe(202)
    const after = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM scheduled_work_item
        WHERE org_id = ? AND kind = 'rpt.patient_cohorts_recompute'`,
      [org.id],
    )) as Array<{ n: number | string }>
    expect(Number(after[0]?.n ?? 0)).toBe(Number(before[0]?.n ?? 0))
    expect(await memberCount(org.id)).toBe(membersBefore)

    current = units
    expect(
      (await request(app).get(`/api/rpt/patient-cohorts/recomputes/${generateSlug()}`)).status,
    ).toBe(403)
    current = none
    expect(
      (await request(app).get(`/api/rpt/patient-cohorts/recomputes/${generateSlug()}`)).status,
    ).toBe(403)
    current = principalFor(
      admin,
      org,
      { kind: 'unrestricted' },
      {
        method: 'assistant_bearer',
        grantId: 1,
        grantSlug: 'grant',
        oauthClientId: 'client',
        via: 'direct',
      },
    )
    const bearerGet = await request(app).get(
      `/api/rpt/patient-cohorts/recomputes/${generateSlug()}`,
    )
    expect(bearerGet.status).toBe(403)

    current = unrestricted
    const otherKind = new ScheduledWorkItem()
    otherKind.slug = generateSlug()
    otherKind.orgId = org.id
    otherKind.kind = 'vcp.precompute'
    otherKind.payloadJson = {}
    otherKind.status = 'succeeded'
    otherKind.availableAt = new Date(clock.getTime())
    otherKind.attempt = 0
    await AppDataSource.getRepository(ScheduledWorkItem).save(otherKind)
    const wrongKind = await request(app).get(
      `/api/rpt/patient-cohorts/recomputes/${otherKind.slug}`,
    )
    expect(wrongKind.status).toBe(404)
  })
})
