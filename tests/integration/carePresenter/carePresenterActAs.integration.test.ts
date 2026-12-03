import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type FeatureKey,
} from '@quiver/types'
import { CARE_PRESENTER_AUDIT_ACTIONS } from '../../../apps/api/src/audit/carePresenterAuditActions'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'
import { describeDb } from '../setup'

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

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

describeDb('presenter mode while acting as (AC-81)', () => {
  const orgIds: number[] = []
  let previousAuditOrg: string | undefined
  let app: Express
  let idTokenSigningKey: KeyLike
  let operator: ReturnType<typeof request.agent>
  let operatorUserId = 0
  let bareUserId = 0
  let grantedUserId = 0
  let networkUserId = 0
  let closedSlug = ''
  let openSlug = ''
  let patientSlug = ''
  let visitSlug = ''
  let openPatientSlug = ''
  let openVisitSlug = ''
  let grantedOrgId = 0

  beforeAll(async () => {
    previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    const sys = await seedOrg(AppDataSource, {
      name: `Presenter act-as sys ${generateSlug()}`,
      type: PLATFORM,
    })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    const platform = await seedOrg(AppDataSource, {
      name: `Presenter act-as platform ${generateSlug()}`,
      type: PLATFORM,
    })
    const bare = await seedOrg(AppDataSource, {
      name: `Presenter act-as bare ${generateSlug()}`,
      type: PRACTICE,
    })
    const granted = await seedOrg(AppDataSource, {
      name: `Presenter act-as granted ${generateSlug()}`,
      type: PRACTICE,
    })
    const network = await seedOrg(AppDataSource, {
      name: `Presenter act-as network ${generateSlug()}`,
      type: NETWORK,
    })
    const closed = await seedOrg(AppDataSource, {
      name: `Presenter act-as closed ${generateSlug()}`,
      type: PRACTICE,
    })
    const open = await seedOrg(AppDataSource, {
      name: `Presenter act-as open ${generateSlug()}`,
      type: PRACTICE,
    })
    orgIds.push(sys.id, platform.id, bare.id, granted.id, network.id, closed.id, open.id)
    grantedOrgId = granted.id
    closedSlug = closed.slug
    openSlug = open.slug
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: closed.id,
      context: PORTFOLIO,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: closed.id,
      context: STAKEHOLDER,
    })
    await seedRelationship(AppDataSource, {
      sourceOrgId: network.id,
      targetOrgId: open.id,
      context: PORTFOLIO,
    })
    // seedOrg copies feature_default. Presenter accepts clinical review or Bullseye,
    // and both are on for these roles. The bare practice is the denial case.
    await setGrant(bare.id, 'cdr.clinical-review.read', 'practice_pcc', false)
    await setGrant(bare.id, 'bullseye.viewer', 'practice_pcc', false)
    await setGrant(granted.id, 'cdr.clinical-review.read', 'practice_pcc', true)
    await setGrant(network.id, 'cdr.clinical-review.read', 'org_admin', true)

    const domain = `${generateSlug()}.presenter-actas.test`
    await seedAuthDomain(AppDataSource, {
      orgId: platform.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const operatorUser = await seedUser(AppDataSource, {
      orgId: platform.id,
      email: `operator@${domain}`,
      isAdmin: true,
    })
    const bareUser = await seedUser(AppDataSource, {
      orgId: bare.id,
      email: `bare-${generateSlug()}@example.test`,
    })
    const grantedUser = await seedUser(AppDataSource, {
      orgId: granted.id,
      email: `granted-${generateSlug()}@example.test`,
    })
    const networkUser = await seedUser(AppDataSource, {
      orgId: network.id,
      email: `network-${generateSlug()}@example.test`,
      isAdmin: true,
    })
    operatorUserId = operatorUser.id
    bareUserId = bareUser.id
    grantedUserId = grantedUser.id
    networkUserId = networkUser.id
    ;({ patientSlug, visitSlug } = await seedPatientVisit(granted.id))
    ;({ patientSlug: openPatientSlug, visitSlug: openVisitSlug } = await seedPatientVisit(open.id))
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
    operator = request.agent(app)
    await loginWithMockJwtCallback(operator, {
      app,
      email: operatorUser.email,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })
  })

  afterAll(async () => {
    try {
      if (AppDataSource.isInitialized && orgIds.length > 0) {
        for (const table of [
          'care_presenter_screen_shown',
          'care_presenter_session',
          'cdr_visit',
          'cdr_patient',
          'cdr_source_capture',
          'cdr_ingestion_run',
        ]) {
          await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
        }
        await AppDataSource.query(
          `DELETE FROM org_relationship WHERE source_org_id IN (?) OR target_org_id IN (?)`,
          [orgIds, orgIds],
        )
        await AppDataSource.query(
          `DELETE FROM audit_log WHERE actor_org_id IN (?) OR effective_org_id IN (?)`,
          [orgIds, orgIds],
        )
        await AppDataSource.query(`DELETE FROM location WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(`DELETE FROM org_feature_grant WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(`DELETE FROM auth_domain_org_membership WHERE org_id IN (?)`, [
          orgIds,
        ])
        await AppDataSource.query(
          `DELETE m FROM user_org_membership m INNER JOIN user u ON u.id = m.user_id WHERE u.org_id IN (?)`,
          [orgIds],
        )
        await AppDataSource.query(`DELETE FROM auth_domain WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(
          `DELETE p FROM user_feature_assignment_practice p
             INNER JOIN user_feature_assignment a ON a.id = p.assignment_id
             INNER JOIN user u ON u.id = a.user_id
             WHERE u.org_id IN (?)`,
          [orgIds],
        )
        await AppDataSource.query(
          `DELETE a FROM user_feature_assignment a INNER JOIN user u ON u.id = a.user_id WHERE u.org_id IN (?)`,
          [orgIds],
        )
        await AppDataSource.query(`DELETE FROM user WHERE org_id IN (?)`, [orgIds])
        await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
      }
    } finally {
      if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
      else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
    }
  })

  it('refuses a target without the clinical grant, then allows one who has it', async () => {
    expect((await operator.post('/api/me/impersonate').send({ userId: bareUserId })).status).toBe(
      204,
    )
    const denied = await operator.post('/api/cdr/presenter-sessions').send({
      patientSlug,
      visitSlug,
    })
    expect(denied.status).toBe(403)
    expect(await operator.delete('/api/me/impersonate')).toMatchObject({ status: 204 })

    expect(
      (await operator.post('/api/me/impersonate').send({ userId: grantedUserId })).status,
    ).toBe(204)
    const started = await operator.post('/api/cdr/presenter-sessions').send({
      patientSlug,
      visitSlug,
    })
    expect(started.status, JSON.stringify(started.body)).toBe(201)
    const rows = (await AppDataSource.query(
      `SELECT presenter_user_id AS presenterUserId, acting_as_user_id AS actingAsUserId
       FROM care_presenter_session WHERE org_id = ?`,
      [grantedOrgId],
    )) as Array<{ presenterUserId: number; actingAsUserId: number | null }>
    expect(rows).toHaveLength(1)
    expect(Number(rows[0]?.actingAsUserId)).toBe(grantedUserId)
    expect(Number(rows[0]?.presenterUserId)).toBe(operatorUserId)
    const audits = (await AppDataSource.query(
      `SELECT actor_user_id AS actorUserId, acting_as_user_id AS actingAsUserId
       FROM audit_log
       WHERE effective_org_id = ? AND action = ?`,
      [grantedOrgId, CARE_PRESENTER_AUDIT_ACTIONS.started],
    )) as Array<{ actorUserId: number; actingAsUserId: number | null }>
    expect(audits).toHaveLength(1)
    expect(Number(audits[0]?.actorUserId)).toBe(operatorUserId)
    expect(Number(audits[0]?.actingAsUserId)).toBe(grantedUserId)
    expect((await operator.delete('/api/me/impersonate')).status).toBe(204)
  })

  it('refuses a stakeholder context that leaves PHI access false, and allows the same user where PHI access stays', async () => {
    expect(
      (await operator.post('/api/me/impersonate').send({ userId: networkUserId })).status,
    ).toBe(204)
    const denied = await operator
      .post('/api/cdr/presenter-sessions')
      .set('X-Org-Context', closedSlug)
      .send({ patientSlug, visitSlug })
    expect(denied.status).toBe(403)
    const allowed = await operator
      .post('/api/cdr/presenter-sessions')
      .set('X-Org-Context', openSlug)
      .send({ patientSlug: openPatientSlug, visitSlug: openVisitSlug })
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(201)
    expect((await operator.delete('/api/me/impersonate')).status).toBe(204)
  })
})

async function setGrant(
  orgId: number,
  featureKey: FeatureKey,
  roleKey: string,
  enabled: boolean,
): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const row = await repo.findOne({ where: { orgId, roleKey, featureKey } })
  if (row == null) {
    throw new Error(`missing ${roleKey} grant for ${featureKey} on org ${orgId}`)
  }
  if (row.enabled === enabled) return
  row.enabled = enabled
  await repo.save(row)
}

async function seedPatientVisit(
  orgId: number,
): Promise<{ patientSlug: string; visitSlug: string }> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'presenter-act-as'
  run.startedAt = new Date('2026-11-22T15:00:00.000Z')
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrRecordKind = 'patient'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = run.startedAt
  cap.lastSeenAt = run.startedAt
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCap.id
  patient.givenName = 'Pat'
  patient.familyName = 'Fixture'
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
  const location = new Location()
  location.orgId = orgId
  location.name = 'Presenter clinic'
  location.type = 'clinic'
  location.timeZone = 'America/Chicago'
  const savedLocation = await AppDataSource.getRepository(Location).save(location)
  const visit = new CdrVisit()
  visit.orgId = orgId
  visit.patientId = savedPatient.id
  visit.locationId = savedLocation.id
  visit.sourceCaptureId = savedCap.id
  visit.scheduledAt = new Date('2026-11-22T15:30:00.000Z')
  visit.status = 'completed'
  visit.visitAnchorDate = '2026-11-22'
  visit.deactivatedAt = null
  const savedVisit = await AppDataSource.getRepository(CdrVisit).save(visit)
  return { patientSlug: savedPatient.slug, visitSlug: savedVisit.slug }
}
