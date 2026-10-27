import { createRequire } from 'node:module'
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest'
import request from 'supertest'
import type { Express } from 'express'
import type { QueryFailedError as QueryFailedErrorType } from 'typeorm'
import { DEFINITION_VERSION } from '@quiver/definitions'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { User } from '../../../apps/api/src/entities/User'
import { UserOperatingUnitGrant } from '../../../apps/api/src/entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { setAuditContextModeForTests } from '../../../apps/api/src/middleware/auditContext'
import { EncryptedFieldService } from '../../../apps/api/src/services/crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../../apps/api/src/services/platformSettings/PlatformSettingsService'
import {
  setCohortRecomputeClockForTests,
  setCohortRenewSchedulerForTests,
} from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import { SecretsLoader } from '../../../apps/api/src/services/secrets/SecretsLoader'
import {
  resetWorkQueueAcceptingForTests,
  runWorkQueueTick,
} from '../../../apps/api/src/services/workQueue/runWorkQueueTick'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain } from '../seed'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return { ...actual, exchangeAuthorizationCode }
})

export const INTENT = 'RPT_PATIENT_COHORTS_RECOMPUTE_INTENT'
export const COMPLETED = 'RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED'
export const SKIPPED = 'RPT_PATIENT_COHORTS_RECOMPUTE_SKIPPED'
export const COMPUTATION_VERSION = DEFINITION_VERSION

export type CohortAgent = ReturnType<typeof request.agent>

const apiRequire = createRequire(new URL('../../../apps/api/package.json', import.meta.url))
const { QueryFailedError } = apiRequire('typeorm') as {
  QueryFailedError: new (
    query: string,
    parameters: unknown[],
    driverError: unknown,
  ) => QueryFailedErrorType
}

export function mysqlDuplicateKeyError(): QueryFailedErrorType {
  return new QueryFailedError('INSERT', [], { errno: 1062 })
}

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const practiceScope = NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code
const unitsScope = NONCLINICAL_SCOPE_BY_KEY.get('units')!.code
const noneScope = NONCLINICAL_SCOPE_BY_KEY.get('none')!.code

export type CohortRecomputeFixture = {
  clock: Date
  app: Express
  http: CohortAgent
  adminAgent: CohortAgent
  otherAgent: CohortAgent
  unitsAgent: CohortAgent
  noneAgent: CohortAgent
  bareAgent: CohortAgent
  foreignAgent: CohortAgent
  operatorAgent: CohortAgent
  operatorUser: User
  org: Org
  bareOrg: Org
  foreignOrg: Org
  admin: User
  appointmentSlug: string
  appointmentId: number
}

let active: CohortRecomputeFixture | null = null

const emailDomain = `${generateSlug()}.cohort.test`

async function enableFeature(orgId: number, featureKey: string): Promise<void> {
  const grant = new OrgFeatureGrant()
  grant.orgId = orgId
  grant.roleKey = 'practice_manager'
  grant.featureKey = featureKey as OrgFeatureGrant['featureKey']
  grant.enabled = true
  await AppDataSource.getRepository(OrgFeatureGrant).save(grant)
}

export async function makeOrg(name: string, withFeature: boolean): Promise<Org> {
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
  user.email = `cohort-${generateSlug()}@${emailDomain}`.toLowerCase()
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

async function login(agent: CohortAgent, email: string, idTokenSigningKey: unknown): Promise<void> {
  await loginWithMockJwtCallback(agent, {
    app: active!.app,
    email,
    idTokenSigningKey: idTokenSigningKey as Parameters<
      typeof loginWithMockJwtCallback
    >[1]['idTokenSigningKey'],
    exchangeAuthorizationCode,
  })
}

function membership(userId: number, orgId: number, nonclinicalScope: number): UserOrgMembership {
  return AppDataSource.getRepository(UserOrgMembership).create({
    userId,
    orgId,
    isAdmin: true,
    isProvider: false,
    nonclinicalScope,
    cdrEhrUserId: null,
    deactivatedAt: null,
  })
}

export function installCohortRecomputeFixture(): CohortRecomputeFixture {
  const state = {} as CohortRecomputeFixture
  active = state
  const previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID

  beforeAll(async () => {
    state.org = await makeOrg(`Cohort ${generateSlug()}`, true)
    state.bareOrg = await makeOrg(`Cohort bare ${generateSlug()}`, false)
    state.foreignOrg = await makeOrg(`Cohort foreign ${generateSlug()}`, true)
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(state.org.id)
    const ou = new OperatingUnit()
    ou.orgId = state.org.id
    ou.slug = generateSlug()
    ou.name = 'Only unit'
    ou.code = null
    ou.deactivatedAt = null
    await AppDataSource.getRepository(OperatingUnit).save(ou)
    state.admin = await makeUser(state.org)
    const unitsUser = await makeUser(state.org)
    const noneUser = await makeUser(state.org)
    const bareUser = await makeUser(state.bareOrg)
    const foreignUser = await makeUser(state.foreignOrg)
    const platform = new Org()
    platform.name = `Cohort platform ${generateSlug()}`
    platform.type = PLATFORM_ORG_TYPE_CODE
    platform.isHipaaCe = false
    platform.deactivatedAt = null
    const platformOrg = await AppDataSource.getRepository(Org).save(platform)
    state.operatorUser = await makeUser(platformOrg)
    await AppDataSource.getRepository(UserOrgMembership).save([
      membership(state.admin.id, state.org.id, practiceScope),
      membership(unitsUser.id, state.org.id, unitsScope),
      membership(noneUser.id, state.org.id, noneScope),
      membership(bareUser.id, state.bareOrg.id, practiceScope),
      membership(foreignUser.id, state.foreignOrg.id, practiceScope),
      membership(state.operatorUser.id, platformOrg.id, practiceScope),
    ])
    await AppDataSource.getRepository(UserOperatingUnitGrant).save(
      AppDataSource.getRepository(UserOperatingUnitGrant).create({
        userId: unitsUser.id,
        orgId: state.org.id,
        operatingUnitId: ou.id,
      }),
    )
    await seedAuthDomain(AppDataSource, {
      orgId: state.org.id,
      domain: emailDomain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    applyIntegrationAuthEnv()
    const booted = await createIntegrationApp(AppDataSource)
    state.app = booted.app
    const key = booted.idTokenSigningKey
    state.adminAgent = request.agent(state.app)
    state.otherAgent = request.agent(state.app)
    state.unitsAgent = request.agent(state.app)
    state.noneAgent = request.agent(state.app)
    state.bareAgent = request.agent(state.app)
    state.foreignAgent = request.agent(state.app)
    state.operatorAgent = request.agent(state.app)
    await login(state.adminAgent, state.admin.email, key)
    await login(state.otherAgent, state.admin.email, key)
    await login(state.unitsAgent, unitsUser.email, key)
    await login(state.noneAgent, noneUser.email, key)
    await login(state.bareAgent, bareUser.email, key)
    await login(state.foreignAgent, foreignUser.email, key)
    await login(state.operatorAgent, state.operatorUser.email, key)
    await seedAppointmentType(state)
  })

  afterAll(() => {
    if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
  })

  beforeEach(async () => {
    state.http = state.adminAgent
    state.clock = new Date('2026-06-01T12:00:00.000Z')
    setAuditContextModeForTests('present')
    setCohortRecomputeClockForTests(() => new Date(state.clock.getTime()))
    setCohortRenewSchedulerForTests(() => () => {})
    resetWorkQueueAcceptingForTests()
    await AppDataSource.query(
      'DELETE FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?, ?, ?)',
      [state.org.id, state.bareOrg.id, state.foreignOrg.id],
    )
    await AppDataSource.query(
      `DELETE FROM scheduled_work_item WHERE org_id IN (?, ?, ?) AND kind = 'rpt.patient_cohorts_recompute'`,
      [state.org.id, state.bareOrg.id, state.foreignOrg.id],
    )
  })

  afterEach(() => {
    setAuditContextModeForTests('present')
    setCohortRecomputeClockForTests(null)
    setCohortRenewSchedulerForTests(null)
    vi.restoreAllMocks()
  })

  return state
}

async function seedAppointmentType(state: CohortRecomputeFixture): Promise<void> {
  const run = new CdrIngestionRun()
  run.orgId = state.org.id
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'cohort-test'
  run.startedAt = new Date()
  run.status = 'running'
  await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const capture = new CdrSourceCapture()
  capture.orgId = state.org.id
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
  appointment.orgId = state.org.id
  appointment.slug = generateSlug()
  appointment.sourceCaptureId = capture.id
  appointment.ehrSystem = 1
  appointment.ehrId = capture.ehrRecordId
  appointment.name = 'Eval'
  appointment.deactivatedAt = null
  const savedType = await AppDataSource.getRepository(CdrAppointmentType).save(appointment)
  state.appointmentSlug = savedType.slug
  state.appointmentId = savedType.id
}

export async function auditRows(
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

export function asRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') return JSON.parse(raw) as Record<string, unknown>
  return (raw ?? {}) as Record<string, unknown>
}

export function detailsOf(row: Record<string, unknown>): Record<string, unknown> {
  return asRecord(row.details)
}

export async function memberCount(orgId: number): Promise<number> {
  const rows = (await AppDataSource.query(
    'SELECT COUNT(*) AS n FROM rpt_org_monthly_cohort_member WHERE org_id = ?',
    [orgId],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

export async function workRow(slug: string): Promise<Record<string, unknown> | null> {
  const rows = (await AppDataSource.query(
    `SELECT slug, status, outcome, kind, payload_json AS payloadJson
     FROM scheduled_work_item WHERE slug = ?`,
    [slug],
  )) as Array<Record<string, unknown>>
  return rows[0] ?? null
}

export async function lockCount(orgId: number): Promise<number> {
  const rows = (await AppDataSource.query(
    'SELECT COUNT(*) AS n FROM rpt_org_cohort_recompute_lock WHERE org_id = ?',
    [orgId],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

export async function cohortWorkCount(orgId: number): Promise<number> {
  const rows = (await AppDataSource.query(
    `SELECT COUNT(*) AS n FROM scheduled_work_item
      WHERE org_id = ? AND kind = 'rpt.patient_cohorts_recompute'`,
    [orgId],
  )) as Array<{ n: number | string }>
  return Number(rows[0]?.n ?? 0)
}

export async function tick(orgIds: readonly number[]): Promise<void> {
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
    now: () => new Date(active!.clock.getTime()),
    onlyOrgIds: orgIds,
  })
}
