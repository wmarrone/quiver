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
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { backfillFinancialPersonAssignments } from '../../../apps/api/src/migrations/1745645100149-FinancialPersonAssignmentBackfill'
import { Location } from '../../../apps/api/src/entities/Location'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import {
  loadAuthorizedFinancialTree,
  VcpOrgRollupService,
} from '../../../apps/api/src/services/vcp/vcpOrgRollupService'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import {
  seedAuthDomain,
  seedNetworkIwmsAssignments,
  seedOrg,
  seedRelationship,
  seedUser,
} from '../seed'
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

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code
const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const SUPPORT = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

const PATIENT_PATHS = [
  '/api/financial/portfolio/worklist',
  '/api/financial/portfolio/ledger',
  '/api/financial/portfolio/opportunity-visits',
] as const

describeDb('integration: sticky stakeholder reach', () => {
  const orgIds: number[] = []
  let previousAuditOrg: string | undefined
  let app: Express
  let idTokenSigningKey: KeyLike
  let networkAgent: ReturnType<typeof request.agent>
  let operatorAgent: ReturnType<typeof request.agent>
  let investorAgent: ReturnType<typeof request.agent>
  let openSlug = ''
  let closedSlug = ''
  let groupSlug = ''
  let targetSlug = ''
  let openLocationId = 0
  let closedLocationId = 0
  let childLocationId = 0
  let deepLocationId = 0
  let networkId = 0
  let openId = 0
  let closedId = 0
  let childId = 0
  let deepId = 0
  let investorUserId = 0

  beforeAll(async () => {
    previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    const sys = await seedOrg(AppDataSource, {
      name: `Dual path sys ${generateSlug()}`,
      type: PLATFORM,
    })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    orgIds.push(sys.id)
    const network = await seedOrg(AppDataSource, {
      name: `Dual path N ${generateSlug()}`,
      type: NETWORK,
    })
    const group = await seedOrg(AppDataSource, {
      name: `Dual path G ${generateSlug()}`,
      type: NETWORK,
      isPracticeGroup: true,
    })
    const deeper = await seedOrg(AppDataSource, {
      name: `Dual path R ${generateSlug()}`,
      type: NETWORK,
    })
    const open = await seedOrg(AppDataSource, {
      name: `Dual path open ${generateSlug()}`,
      type: PRACTICE,
    })
    const closed = await seedOrg(AppDataSource, {
      name: `Dual path closed ${generateSlug()}`,
      type: PRACTICE,
    })
    const child = await seedOrg(AppDataSource, {
      name: `Dual path child ${generateSlug()}`,
      type: PRACTICE,
    })
    const deep = await seedOrg(AppDataSource, {
      name: `Dual path deep ${generateSlug()}`,
      type: PRACTICE,
    })
    const platform = await seedOrg(AppDataSource, {
      name: `Dual path platform ${generateSlug()}`,
      type: PLATFORM,
    })
    const investor = await seedOrg(AppDataSource, {
      name: `Dual path investor ${generateSlug()}`,
      type: INVESTOR,
    })
    orgIds.push(
      network.id,
      group.id,
      deeper.id,
      open.id,
      closed.id,
      child.id,
      deep.id,
      platform.id,
      investor.id,
    )
    const edges = [
      [network.id, open.id, PORTFOLIO],
      [network.id, closed.id, PORTFOLIO],
      [network.id, closed.id, STAKEHOLDER],
      [network.id, group.id, PORTFOLIO],
      [network.id, group.id, STAKEHOLDER],
      [group.id, child.id, PORTFOLIO],
      [group.id, deeper.id, HOLDING],
      [deeper.id, deep.id, PORTFOLIO],
    ] as const
    for (const [sourceOrgId, targetOrgId, context] of edges) {
      await seedRelationship(AppDataSource, { sourceOrgId, targetOrgId, context })
    }
    await seedRelationship(AppDataSource, {
      sourceOrgId: investor.id,
      targetOrgId: network.id,
      context: SUPPORT,
    })
    openLocationId = await seedClinic(open.id)
    closedLocationId = await seedClinic(closed.id)
    childLocationId = await seedClinic(child.id)
    deepLocationId = await seedClinic(deep.id)
    openSlug = open.slug
    closedSlug = closed.slug
    groupSlug = group.slug
    targetSlug = network.slug
    networkId = network.id
    openId = open.id
    closedId = closed.id
    childId = child.id
    deepId = deep.id
    await grant(network.id, 'financial.dashboard.portfolio')
    await grant(network.id, 'operational.facilities.manage')
    await grant(platform.id, 'vcp.planner', 'platform_admin')
    await grant(investor.id, 'vcp.planner')
    const networkUser = await seedCaller(network.id, 'network')
    await seedNetworkIwmsAssignments(AppDataSource, networkUser.id, network.id, [
      'operational.facilities.manage',
    ])
    const operatorUser = await seedCaller(platform.id, 'operator')
    const investorUser = await seedCaller(investor.id, 'investor')
    investorUserId = investorUser.id
    const backfillRunner = AppDataSource.createQueryRunner()
    try {
      await backfillFinancialPersonAssignments(backfillRunner)
    } finally {
      await backfillRunner.release()
    }
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
    networkAgent = await login(networkUser.email)
    operatorAgent = await login(operatorUser.email)
    investorAgent = await login(investorUser.email)
  })

  afterAll(async () => {
    try {
      if (AppDataSource.isInitialized && orgIds.length > 0) await deleteSeeded(orgIds)
    } finally {
      if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
      else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
    }
  })

  it('denies patient detail on the stakeholder path and keeps the portfolio-only path', async () => {
    for (const path of PATIENT_PATHS) {
      const denied = await networkAgent.get(path).query(patientQuery(path, closedLocationId))
      expect(denied.status, JSON.stringify(denied.body)).toBe(403)
      const openRead = await networkAgent.get(path).query(patientQuery(path, openLocationId))
      expect(openRead.status, JSON.stringify(openRead.body)).toBe(200)
    }
    const switched = await networkAgent
      .get('/api/financial/portfolio/worklist')
      .set('X-Org-Context', closedSlug)
      .query(patientQuery(PATIENT_PATHS[0], closedLocationId))
    expect(switched.status, JSON.stringify(switched.body)).toBe(403)
    const atGroup = await networkAgent
      .get('/api/financial/portfolio/worklist')
      .set('X-Org-Context', groupSlug)
      .query(patientQuery(PATIENT_PATHS[0], childLocationId))
    expect(atGroup.status, JSON.stringify(atGroup.body)).toBe(403)
    const grandchild = await networkAgent
      .get('/api/financial/portfolio/worklist')
      .set('X-Org-Context', groupSlug)
      .query(patientQuery(PATIENT_PATHS[0], deepLocationId))
    expect(grandchild.status, JSON.stringify(grandchild.body)).toBe(403)
    const service = new VcpOrgRollupService(AppDataSource)
    const production = await service.authorizedFinancialTree(networkId)
    const reversed = await loadAuthorizedFinancialTree(AppDataSource, networkId, {
      stakeholderBeforePortfolio: true,
    })
    for (const tree of [production, reversed]) {
      expect(tree.nodesByOrgId.get(openId)?.canAccessPhi).toBe(true)
      expect(tree.nodesByOrgId.get(closedId)?.canAccessPhi).toBe(false)
      expect(tree.nodesByOrgId.get(childId)?.canAccessPhi).toBe(false)
      expect(tree.nodesByOrgId.get(deepId)?.canAccessPhi).toBe(false)
    }
  })

  it('refuses a persisted write on the restricted practice and allows one on the portfolio practice', async () => {
    const before = await locationCount()
    const beforeContact = await tableCount('contact')
    const beforeUser = await tableCount('user')
    const beforeAudit = await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM audit_log WHERE action = 'LOCATION_CREATED' AND effective_org_id = ?`,
      [closedId],
    )
    const denied = await networkAgent
      .post('/api/locations')
      .set('X-Org-Context', closedSlug)
      .send({ name: 'Closed clinic', type: 'physical', ownerPracticeSlug: closedSlug })
    expect(denied.status, JSON.stringify(denied.body)).toBe(403)
    expect(await locationCount()).toBe(before)
    expect(await tableCount('contact')).toBe(beforeContact)
    expect(await tableCount('user')).toBe(beforeUser)
    const afterAudit = await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM audit_log WHERE action = 'LOCATION_CREATED' AND effective_org_id = ?`,
      [closedId],
    )
    expect(Number(afterAudit[0]?.n ?? 0)).toBe(Number(beforeAudit[0]?.n ?? 0))
    const allowed = await networkAgent
      .post('/api/locations')
      .set('X-Org-Context', openSlug)
      .send({ name: 'Open clinic', type: 'physical', ownerPracticeSlug: openSlug })
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(201)
    expect(await locationCount()).toBe(before + 1)
  })

  it('returns the operator target and an empty tree for an investor and an impersonating operator', async () => {
    const actuals = await operatorAgent
      .get('/api/vcp/planner/actuals')
      .set('X-Org-Context', targetSlug)
      .query({ horizon: 'T3' })
    expect(actuals.status, JSON.stringify(actuals.body)).toBe(200)
    expect(actuals.body.practiceOrgSlugs).toContain(openSlug)
    expect(actuals.body.practiceOrgSlugs).toContain(closedSlug)
    const foreign = await investorAgent
      .get('/api/vcp/planner/actuals')
      .set('X-Org-Context', targetSlug)
      .query({ horizon: 'T3' })
    expect(foreign.status, JSON.stringify(foreign.body)).toBe(200)
    expect(foreign.body.practiceOrgSlugs).toEqual([])
    expect(JSON.stringify(foreign.body)).not.toContain(openSlug)
    const operatorScopes = await operatorAgent
      .get('/api/vcp/kpi-history/tree')
      .set('X-Org-Context', openSlug)
    expect(operatorScopes.status, JSON.stringify(operatorScopes.body)).toBe(200)
    expect(operatorScopes.body.nodes.length).toBeGreaterThan(0)
    expect(operatorScopes.body.defaultSelection).toEqual([`practice:${openSlug}`])
    const foreignScopes = await investorAgent
      .get('/api/vcp/kpi-history/tree')
      .set('X-Org-Context', targetSlug)
    expect(foreignScopes.status, JSON.stringify(foreignScopes.body)).toBe(200)
    expect(foreignScopes.body.nodes).toEqual([])
    expect(foreignScopes.body.defaultSelection).toEqual([])
    const impersonating = await operatorAgent
      .post('/api/me/impersonate')
      .send({ userId: investorUserId })
    expect(impersonating.status, JSON.stringify(impersonating.body)).toBe(204)
    const impersonatedScopes = await operatorAgent
      .get('/api/vcp/kpi-history/tree')
      .set('X-Org-Context', targetSlug)
    expect(impersonatedScopes.status, JSON.stringify(impersonatedScopes.body)).toBe(200)
    expect(impersonatedScopes.body.nodes).toEqual([])
    expect(impersonatedScopes.body.defaultSelection).toEqual([])
    const asInvestor = await operatorAgent
      .get('/api/vcp/planner/actuals')
      .set('X-Org-Context', targetSlug)
      .query({ horizon: 'T3' })
    expect(asInvestor.status, JSON.stringify(asInvestor.body)).toBe(200)
    expect(asInvestor.body.practiceOrgSlugs).toEqual([])
    const stopped = await operatorAgent.delete('/api/me/impersonate')
    expect(stopped.status, JSON.stringify(stopped.body)).toBe(204)
  })

  async function login(email: string): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })
    return agent
  }

  async function locationCount(): Promise<number> {
    return tableCount('location')
  }

  async function tableCount(table: string): Promise<number> {
    const rows = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM \`${table}\` WHERE org_id IN (?)`,
      [orgIds],
    )) as Array<{ n: number | string }>
    return Number(rows[0]?.n ?? 0)
  }
})

function patientQuery(path: string, locationId: number): Record<string, string | number> {
  if (path.endsWith('/ledger')) return { kind: 'invoiced', locationId }
  if (path.endsWith('/worklist')) return { kind: 'undelivered-devices', locationId }
  return { locationId }
}

async function seedClinic(orgId: number): Promise<number> {
  const location = new Location()
  location.orgId = orgId
  location.name = 'Clinic'
  location.type = 'clinic'
  location.timeZone = 'America/Chicago'
  location.internalCode = generateSlug()
  location.operatingUnitId = null
  location.deactivatedAt = null
  const saved = await AppDataSource.getRepository(Location).save(location)
  return saved.id
}

async function grant(orgId: number, featureKey: FeatureKey, roleKey = 'org_admin'): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const existing = await repo.findOne({ where: { orgId, roleKey, featureKey } })
  if (existing != null) {
    existing.enabled = true
    await repo.save(existing)
    return
  }
  const row = new OrgFeatureGrant()
  row.orgId = orgId
  row.roleKey = roleKey
  row.featureKey = featureKey
  row.enabled = true
  await repo.save(row)
}

async function seedCaller(orgId: number, local: string): Promise<{ email: string; id: number }> {
  const domain = `${generateSlug()}.dual-${local}.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const email = `${local}@${domain}`
  const user = await seedUser(AppDataSource, { orgId, email, isAdmin: true })
  return { email, id: user.id }
}

async function deleteSeeded(ids: number[]): Promise<void> {
  const named = (await AppDataSource.query(
    `SELECT id FROM org WHERE name LIKE 'Dual path %'`,
  )) as Array<{ id: number }>
  const all = [...new Set([...ids, ...named.map((row) => Number(row.id))])]
  for (const table of [
    'rpt_location_monthly_hours',
    'rpt_org_location_monthly_kpi_snapshot',
    'rpt_org_monthly_cohort_member',
    'rpt_org_monthly_cohort_materialized',
    'rpt_org_cohort_recompute_lock',
    'rpt_org_planner_metric_snapshot',
  ]) {
    await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [all])
  }
  await AppDataSource.query(
    `DELETE FROM org_relationship WHERE source_org_id IN (?) OR target_org_id IN (?)`,
    [all, all],
  )
  await AppDataSource.query(
    `DELETE FROM audit_log WHERE actor_org_id IN (?) OR effective_org_id IN (?)`,
    [all, all],
  )
  for (const table of [
    'user_feature_assignment',
    'location',
    'org_feature_grant',
    'user_org_membership',
    'user',
    'auth_domain',
  ]) {
    await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [all])
  }
  await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [all])
}
