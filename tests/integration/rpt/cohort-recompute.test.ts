import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import request from 'supertest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  orgUsesNonclinicalGrants,
  roleKeysForUser,
} from '@quiver/types'
import { getCommitSha, getEnvName } from '../../../apps/api/src/config/env'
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
import { LostOrgIngestLeaseError } from '../../../apps/api/src/services/cdr/orgIngestLease'
import { EncryptedFieldService } from '../../../apps/api/src/services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../../apps/api/src/services/platformSettings/PlatformSettingsService'
import { COHORT_RECOMPUTE_ACTIONS } from '../../../apps/api/src/services/rpt/cohortRecomputeAudit'
import {
  setCohortRecomputeClockForTests,
  setCohortRenewSchedulerForTests,
} from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import * as cohortLock from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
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
import * as cohortFacts from '../../../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts'
import * as workHandlers from '../../../apps/api/src/services/workQueue/scheduledWorkHandlers'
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
  actingAsUserId: number | null = null,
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
    actingAsUserId,
  })
}

async function auditRows(
  action: string,
  runSlug?: string,
): Promise<Array<Record<string, unknown>>> {
  const rows = (await AppDataSource.query(
    runSlug == null
      ? `SELECT action, resource_type AS resourceType, resource_id AS resourceId, details,
                actor_user_id AS actorUserId, actor_org_id AS actorOrgId,
                effective_org_id AS effectiveOrgId, acting_as_user_id AS actingAsUserId
         FROM audit_log WHERE action = ?`
      : `SELECT action, resource_type AS resourceType, resource_id AS resourceId, details,
                actor_user_id AS actorUserId, actor_org_id AS actorOrgId,
                effective_org_id AS effectiveOrgId, acting_as_user_id AS actingAsUserId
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

async function lockCount(orgId: number): Promise<number> {
  const rows = (await AppDataSource.query(
    'SELECT COUNT(*) AS n FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
    [orgId],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

async function tick(orgIds: readonly number[]): Promise<void> {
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
    onlyOrgIds: orgIds,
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
    current = unrestricted
    clock = new Date('2026-06-01T12:00:00.000Z')
    setCohortRecomputeClockForTests(() => new Date(clock.getTime()))
    setCohortRenewSchedulerForTests(() => () => {})
    resetWorkQueueAcceptingForTests()
    await AppDataSource.query(
      'DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?, ?, ?)',
      [org.id, bareOrg.id, foreignOrg.id],
    )
    await AppDataSource.query(
      `DELETE FROM scheduled_work_item WHERE org_id IN (?, ?, ?) AND kind = 'rpt.patient_cohorts_recompute'`,
      [org.id, bareOrg.id, foreignOrg.id],
    )
  })

  afterEach(() => {
    setCohortRecomputeClockForTests(null)
    setCohortRenewSchedulerForTests(null)
    vi.restoreAllMocks()
  })

  it('queues one org, refuses a second caller, and ignores body version', async () => {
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
    const payload = asRecord(row?.payloadJson) as {
      newVersion: number
      oldVersion: number
      lockHolder: string
    }
    expect(payload.newVersion).toBe(patientCohortComputationVersion())
    expect(payload.oldVersion).toBe(patientCohortComputationVersion())
    const intents = await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, accepted.body.slug as string)
    expect(intents).toHaveLength(1)
    expect(intents[0]?.resourceType).toBe('rpt_org_monthly_cohort_materialized')
    expect(Number(intents[0]?.resourceId)).toBe(org.id)
    expect(detailsOf(intents[0]!).lockHolder).toBeUndefined()

    const holderBeforeConflict = payload.lockHolder
    const conflict = await request(otherApp).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(conflict.status).toBe(409)
    expect(conflict.body.detail).toBe('A recompute is already running for this org.')
    expect(asRecord((await workRow(accepted.body.slug as string))?.payloadJson).lockHolder).toBe(
      holderBeforeConflict,
    )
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
    await tick([org.id])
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
    clock = new Date(clock.getTime() + 6 * 60 * 1000)
    await reclaimStaleRunningWork(AppDataSource, new Date(clock.getTime()))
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

  it('leaves the pending lockHolder unchanged and records duplicate_pending when the insert collides', async () => {
    current = unrestricted
    const first = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(first.status).toBe(202)
    const slug = first.body.slug as string
    const holder = asRecord((await workRow(slug))?.payloadJson).lockHolder

    const held = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(held.status).toBe(409)
    expect(asRecord((await workRow(slug))?.payloadJson).lockHolder).toBe(holder)
    expect(await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, slug)).toHaveLength(1)

    clock = new Date(clock.getTime() + 46 * 60 * 1000)
    const before = (await auditRows(COHORT_RECOMPUTE_ACTIONS.completed)).filter(
      (row) => detailsOf(row).reason === 'duplicate_pending',
    ).length
    vi.spyOn(workQueue, 'insertCohortRecomputeWork').mockRejectedValueOnce(mysqlDuplicateKeyError())
    const dup = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(dup.status).toBe(409)
    expect(dup.body.slug).not.toBe(slug)
    expect(asRecord((await workRow(slug))?.payloadJson).lockHolder).toBe(holder)
    expect(await lockCount(org.id)).toBe(0)
    const after = (await auditRows(COHORT_RECOMPUTE_ACTIONS.completed)).filter(
      (row) => detailsOf(row).reason === 'duplicate_pending',
    ).length
    expect(after).toBe(before + 1)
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
    await tick([org.id])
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
    await tick([org.id])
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
      `SELECT details FROM audit_log WHERE action = ? AND effective_org_id = ?`,
      [COHORT_RECOMPUTE_ACTIONS.skipped, org.id],
    )) as Array<Record<string, unknown>>
    expect(skips).toHaveLength(1)
    expect(detailsOf(skips[0]!)).toMatchObject({
      reason: 'lock_held',
      systemActor: `vcp-nightly:${getEnvName()}`,
    })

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
    expect(orgUsesNonclinicalGrants(org.type)).toBe(true)
    const activeUnits = await AppDataSource.getRepository(OperatingUnit).count({
      where: { orgId: org.id },
    })
    expect(activeUnits).toBeGreaterThan(0)
    expect(units.nonclinicalScope.kind).toBe('units')
    expect(none.nonclinicalScope.kind).toBe('none')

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
    expect(match).toHaveLength(1)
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
    const acquire = vi.spyOn(cohortLock, 'acquireCohortRecomputeLock')
    const missing = await request(missingAuditApp)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({})
    expect(missing.status).toBe(500)
    expect(missing.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(acquire).not.toHaveBeenCalled()
    expect(await lockCount(org.id)).toBe(0)
    acquire.mockClear()
    const thrown = await request(throwingAuditApp)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({})
    expect(thrown.status).toBe(500)
    expect(acquire).toHaveBeenCalled()
    expect(await lockCount(org.id)).toBe(0)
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

  it('refuses a second post at minute 10 and still claims the same holder at minute 31', async () => {
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-07', to: '2026-07' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    const holder = asRecord((await workRow(slug))?.payloadJson).lockHolder
    clock = new Date(clock.getTime() + 10 * 60 * 1000)
    const second = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(second.status).toBe(409)
    expect(await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, slug)).toHaveLength(1)
    expect(asRecord((await workRow(slug))?.payloadJson).lockHolder).toBe(holder)

    clock = new Date(clock.getTime() + 21 * 60 * 1000)
    await tick([org.id])
    const finished = await workRow(slug)
    expect(finished?.status).toBe('succeeded')
    expect(asRecord(finished?.payloadJson).lockHolder).toBe(holder)
  })

  it('lets a different org acquire while this org holds the lock', async () => {
    const held = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(held.status).toBe(202)
    current = foreign
    const other = await request(otherApp).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(other.status).toBe(202)
    const locks = (await AppDataSource.query(
      'SELECT org_id AS orgId FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?, ?)',
      [org.id, foreignOrg.id],
    )) as Array<{ orgId: number }>
    expect(locks.map((row) => Number(row.orgId)).sort((a, b) => a - b)).toEqual(
      [org.id, foreignOrg.id].sort((a, b) => a - b),
    )
  })

  it('renews across a five-minute jump and stops the next month when the renew does not run', async () => {
    let renew: (() => void) | null = null
    setCohortRenewSchedulerForTests((fn) => {
      renew = fn
      return () => {
        renew = null
      }
    })
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month IN (1, 2)`,
      [org.id],
    )
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    const holder = asRecord((await workRow(slug))?.payloadJson).lockHolder
    const started = clock.getTime()
    const real = cohortFacts.materializeOrgMonth
    let calls = 0
    vi.spyOn(cohortFacts, 'materializeOrgMonth').mockImplementation(async (...args) => {
      calls += 1
      if (calls === 2) {
        clock = new Date(started + 4 * 60 * 1000)
        renew?.()
        await vi.waitFor(async () => {
          const rows = (await AppDataSource.query(
            'SELECT holder, expires_at AS expiresAt FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
            [org.id],
          )) as Array<{ holder: string; expiresAt: Date | string }>
          expect(rows[0]?.holder).toBe(holder)
          expect(new Date(rows[0]!.expiresAt).getTime()).toBeGreaterThan(started + 8 * 60 * 1000)
        })
        clock = new Date(started + 6 * 60 * 1000)
      }
      return real(...args)
    })
    await tick([org.id])
    expect(clock.getTime()).toBeGreaterThan(started + 5 * 60 * 1000)
    const months = (await AppDataSource.query(
      `SELECT month FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month IN (1, 2)`,
      [org.id],
    )) as Array<{ month: number }>
    expect(months.map((row) => Number(row.month)).sort()).toEqual([1, 2])
    expect((await workRow(slug))?.status).toBe('succeeded')

    vi.restoreAllMocks()
    setCohortRenewSchedulerForTests(() => () => {})
    clock = new Date('2026-06-01T12:00:00.000Z')
    await AppDataSource.query('DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id = ?', [
      org.id,
    ])
    await AppDataSource.query(
      `DELETE FROM scheduled_work_item WHERE org_id = ? AND kind = 'rpt.patient_cohorts_recompute'`,
      [org.id],
    )
    await AppDataSource.query(
      `DELETE FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 2`,
      [org.id],
    )
    const again = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02' })
    expect(again.status).toBe(202)
    const againSlug = again.body.slug as string
    const realAgain = cohortFacts.materializeOrgMonth
    let secondCalls = 0
    vi.spyOn(cohortFacts, 'materializeOrgMonth').mockImplementation(async (...args) => {
      secondCalls += 1
      if (secondCalls === 2) clock = new Date(clock.getTime() + 6 * 60 * 1000)
      return realAgain(...args)
    })
    await tick([org.id])
    const month2 = (await AppDataSource.query(
      `SELECT id FROM rpt_org_monthly_cohort_materialized WHERE org_id = ? AND year = 2026 AND month = 2`,
      [org.id],
    )) as unknown[]
    expect(month2).toHaveLength(0)
    const failed = await workRow(againSlug)
    expect(failed?.status).toBe('failed')
    const done = await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, againSlug)
    expect(done).toHaveLength(1)
    expect(detailsOf(done[0]!).outcome).toBe('failed')
    const derived = await request(app).get(`/api/rpt/patient-cohorts/recomputes/${againSlug}`)
    expect(derived.body.status).not.toBe('succeeded')
  })

  it('releases the lock when the handler throws, before the pending expiry', async () => {
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-08', to: '2026-08' })
    expect(accepted.status).toBe(202)
    const expires = (await AppDataSource.query(
      'SELECT expires_at AS expiresAt FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
      [org.id],
    )) as Array<{ expiresAt: Date | string }>
    const expiresAt = new Date(expires[0]!.expiresAt).getTime()
    expect(expiresAt).toBeGreaterThan(clock.getTime())
    vi.spyOn(cohortFacts, 'materializeOrgMonth').mockRejectedValue(
      new LostOrgIngestLeaseError(org.id, 'worker'),
    )
    await tick([org.id])
    expect((await workRow(accepted.body.slug as string))?.outcome).toBe('lost_lease')
    expect(clock.getTime()).toBeLessThan(expiresAt)
    expect(await lockCount(org.id)).toBe(0)
    expect(await cohortLock.acquireCohortRecomputeLock(AppDataSource, org.id, generateSlug())).toBe(
      true,
    )
  })

  it('pairs the intent and completion, including an acting-as user', async () => {
    current = principalFor(
      admin,
      org,
      { kind: 'unrestricted' },
      { method: 'session' },
      unitsUser.id,
    )
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-09', to: '2026-09' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    await tick([org.id])
    const version = patientCohortComputationVersion()
    const who = {
      runSlug: slug,
      from: '2026-09',
      to: '2026-09',
      orgId: org.id,
      oldVersion: version,
      newVersion: version,
      environment: getEnvName(),
      commitSha: getCommitSha(),
    }
    const intents = await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, slug)
    const done = await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, slug)
    expect(intents).toHaveLength(1)
    expect(done).toHaveLength(1)
    expect(detailsOf(intents[0]!)).toMatchObject(who)
    expect(detailsOf(done[0]!)).toMatchObject({
      ...who,
      outcome: 'succeeded',
      monthsVisited: expect.any(Number),
      rowsDeleted: expect.any(Number),
      rowsInserted: expect.any(Number),
    })
    expect(Number(intents[0]?.actorUserId)).toBe(admin.id)
    expect(Number(intents[0]?.actorOrgId)).toBe(org.id)
    expect(Number(intents[0]?.effectiveOrgId)).toBe(org.id)
    expect(Number(intents[0]?.actingAsUserId)).toBe(unitsUser.id)
    expect(Number(done[0]?.actingAsUserId)).toBe(Number(intents[0]?.actingAsUserId))
    expect(detailsOf(intents[0]!).lockHolder).toBeUndefined()
    expect(detailsOf(done[0]!).lockHolder).toBeUndefined()
  })

  it('runs two orgs in order, names the nightly actor, and accepts a 36-month post', async () => {
    const ordered = [org, foreignOrg].sort((left, right) => left.id - right.id)
    const prior = (await AppDataSource.query(
      'SELECT COALESCE(MAX(id), 0) AS id FROM audit_log',
    )) as Array<{
      id: number
    }>
    const priorId = Number(prior[0]?.id ?? 0)
    const result = await precomputeAllOrgs(AppDataSource, {
      orgIds: [org.id, foreignOrg.id],
      dryRun: false,
      trailingMonths: 1,
    })
    expect(result.results.map((row) => row.orgId)).toEqual(ordered.map((row) => row.id))
    const intents = (await AppDataSource.query(
      `SELECT id, effective_org_id AS effectiveOrgId, details, actor_user_id AS actorUserId
       FROM audit_log
       WHERE id > ? AND action = ? AND effective_org_id IN (?, ?)
       ORDER BY id ASC`,
      [priorId, COHORT_RECOMPUTE_ACTIONS.intent, org.id, foreignOrg.id],
    )) as Array<Record<string, unknown>>
    expect(intents.map((row) => Number(row.effectiveOrgId))).toEqual(ordered.map((row) => row.id))
    for (const row of intents) {
      expect(detailsOf(row).systemActor).toBe(`vcp-nightly:${getEnvName()}`)
      expect(row.actorUserId).toBeNull()
    }
    expect(await lockCount(org.id)).toBe(0)
    expect(await lockCount(foreignOrg.id)).toBe(0)

    await AppDataSource.query('DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id = ?', [
      bareOrg.id,
    ])
    const operator = await precomputeAllOrgs(AppDataSource, {
      orgIds: [bareOrg.id],
      dryRun: false,
      trailingMonths: 1,
      cohortRequest: { actorUserId: admin.id, actingAsUserId: null },
    })
    expect(operator.results[0]?.orgId).toBe(bareOrg.id)
    const operatorIntent = (await AppDataSource.query(
      `SELECT actor_user_id AS actorUserId, details FROM audit_log
       WHERE action = ? AND effective_org_id = ?
       ORDER BY id DESC LIMIT 1`,
      [COHORT_RECOMPUTE_ACTIONS.intent, bareOrg.id],
    )) as Array<Record<string, unknown>>
    expect(Number(operatorIntent[0]?.actorUserId)).toBe(admin.id)
    expect(detailsOf(operatorIntent[0]!).systemActor).toBeUndefined()

    const wide = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2023-01', to: '2025-12' })
    expect(wide.status).toBe(202)
    const wideIntent = await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, wide.body.slug as string)
    expect(detailsOf(wideIntent[0]!)).toMatchObject({ from: '2023-01', to: '2025-12' })
  })

  it('ignores a numeric body version and a string body version', async () => {
    const version = patientCohortComputationVersion()
    const numeric = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-10', to: '2026-10', version: 999 })
    expect(numeric.status).toBe(202)
    const numericSlug = numeric.body.slug as string
    expect(
      detailsOf((await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, numericSlug))[0]!),
    ).toMatchObject({
      oldVersion: version,
      newVersion: version,
    })
    await tick([org.id])
    expect(
      detailsOf((await auditRows(COHORT_RECOMPUTE_ACTIONS.completed, numericSlug))[0]!),
    ).toMatchObject({
      oldVersion: version,
      newVersion: version,
    })

    const text = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-11', to: '2026-11', version: 'from-the-client' })
    expect(text.status).toBe(202)
    expect(
      detailsOf((await auditRows(COHORT_RECOMPUTE_ACTIONS.intent, text.body.slug as string))[0]!),
    ).toMatchObject({
      oldVersion: version,
      newVersion: version,
    })
  })

  it('claims a recompute in the first pass while eight older heavy rows are still pending', async () => {
    const heavyOrgs: Org[] = []
    for (let index = 0; index < 8; index += 1) {
      heavyOrgs.push(await makeOrg(`Heavy ${generateSlug()}`, false))
    }
    const repo = AppDataSource.getRepository(ScheduledWorkItem)
    for (const heavy of heavyOrgs) {
      const row = new ScheduledWorkItem()
      row.orgId = heavy.id
      row.kind = 'vcp.precompute'
      row.payloadJson = {}
      row.status = 'pending'
      row.availableAt = new Date(clock.getTime())
      row.attempt = 0
      await repo.save(row)
    }
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-12', to: '2026-12' })
    expect(accepted.status).toBe(202)
    const order: string[] = []
    const real = workHandlers.runScheduledWorkHandler
    vi.spyOn(workHandlers, 'runScheduledWorkHandler').mockImplementation(
      async (dataSource, item, throwIfLostLease, context) => {
        order.push(item.kind)
        if (item.kind === 'rpt.patient_cohorts_recompute') {
          return real(dataSource, item, throwIfLostLease, context)
        }
        return { outcome: 'completed', counts: {} }
      },
    )
    await tick([org.id, ...heavyOrgs.map((heavy) => heavy.id)])
    const cohortAt = order.indexOf('rpt.patient_cohorts_recompute')
    expect(cohortAt).toBeGreaterThanOrEqual(0)
    expect(order.slice(0, cohortAt)).not.toContain('vcp.precompute')
    expect((await workRow(accepted.body.slug as string))?.status).toBe('succeeded')
  })

  it('does not mark a finished run interrupted when reclaim runs as the lock is released', async () => {
    const accepted = await request(app)
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-06', to: '2026-06' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    let reclaimed = false
    const real = cohortLock.releaseCohortRecomputeLock
    vi.spyOn(cohortLock, 'releaseCohortRecomputeLock').mockImplementation(
      async (dataSource, orgId, holder) => {
        if (!reclaimed && orgId === org.id) {
          reclaimed = true
          await reclaimStaleRunningWork(dataSource, new Date(clock.getTime()))
        }
        return real(dataSource, orgId, holder)
      },
    )
    await tick([org.id])
    expect(reclaimed).toBe(true)
    const finished = await workRow(slug)
    expect(finished?.status).toBe('succeeded')
    expect(finished?.status).not.toBe('interrupted')
  })

  it('releases the lock and returns 500 when the work insert fails after the intent', async () => {
    const before = (await auditRows(COHORT_RECOMPUTE_ACTIONS.completed)).filter(
      (row) => detailsOf(row).reason === 'enqueue_failed',
    ).length
    vi.spyOn(workQueue, 'insertCohortRecomputeWork').mockRejectedValueOnce(new Error('insert down'))
    const response = await request(app).post('/api/rpt/patient-cohorts/recompute').send({})
    expect(response.status).toBe(500)
    expect(response.status).not.toBe(202)
    expect(await lockCount(org.id)).toBe(0)
    const after = (await auditRows(COHORT_RECOMPUTE_ACTIONS.completed)).filter(
      (row) => detailsOf(row).reason === 'enqueue_failed',
    ).length
    expect(after).toBe(before + 1)
    const added = (await auditRows(COHORT_RECOMPUTE_ACTIONS.completed)).filter(
      (row) => detailsOf(row).reason === 'enqueue_failed',
    )
    expect(detailsOf(added[added.length - 1]!).outcome).toBe('failed')
  })
})
