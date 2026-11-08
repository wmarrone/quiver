import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import type { Request, Response } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  FINANCIAL_LEDGER_KINDS,
  FINANCIAL_WORKLIST_KINDS,
  generateSlug,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  type FeatureKey,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrLineItem } from '../../../apps/api/src/entities/CdrLineItem'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { Location } from '../../../apps/api/src/entities/Location'
import { LocationTag } from '../../../apps/api/src/entities/LocationTag'
import { LocationTagAssignment } from '../../../apps/api/src/entities/LocationTagAssignment'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { Org } from '../../../apps/api/src/entities/Org'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { UNRESTRICTED_NONCLINICAL_SCOPE } from '../../../apps/api/src/services/authz/resolveNonclinicalScope'
import { loadFinancialCatalog } from '../../../apps/api/src/services/financial/financialCatalog'
import { wallPartsInZone } from '../../../apps/api/src/services/financial/locationMonthWindow'
import { resolveFinancialDashboardScope } from '../../../apps/api/src/services/financial/financialDashboardScope'
import { createVcpPlannerActualsService } from '../../../apps/api/src/services/vcp/vcpPlannerActualsService'
import { createVcpPlannerBreakoutService } from '../../../apps/api/src/services/vcp/vcpPlannerBreakoutService'
import { CrossOrgAccessResolver } from '../../../apps/api/src/services/authz/CrossOrgAccessResolver'
import { resolveOpsScope } from '../../../apps/api/src/services/operational/resolveOpsScope'
import { VcpOrgRollupService } from '../../../apps/api/src/services/vcp/vcpOrgRollupService'
import { User } from '../../../apps/api/src/entities/User'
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

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUPPORT_SERVICE = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const SUPPORT = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code

const ZONE = 'America/Chicago'
const P_CENTS = 11_100
const Q_CENTS = 22_200
const HELD_CENTS = 5_100
const DEEP_CENTS = 6_100
const BLOCKED_CENTS = 7_100

const PORTFOLIO_PATHS = [
  '/api/financial/portfolio/month-to-date',
  '/api/financial/portfolio/forecast',
  '/api/financial/portfolio/worklist',
  '/api/financial/portfolio/ledger',
  '/api/financial/portfolio/opportunity-visits',
] as const

type Site = {
  org: Org
  location: Location
  unit: OperatingUnit
  tag: LocationTag
  patientSlug: string
  patientName: string
}

type Caller = { email: string }

type World = {
  orgIds: number[]
  r1: Org
  n: Org
  s: Org
  r1p: Site
  r2p: Site
  p: Site
  pUnattributedPatientSlug: string
  q: Site
  y: Org
  further: Org
  investor: Org
  held: Site
  deepGroup: Org
  deepPractice: Site
  behindSupport: Site
  otherInvestorPractice: Site
  r1User: Caller
  nUser: Caller
  sUser: Caller
  investorUser: Caller
  otherInvestorUser: Caller
  networkUser: Caller
  holdingUser: Caller
  stakeholderUser: Caller
  networkHome: Org
  holdingHome: Org
  stakeholderHome: Org
  networkNear: Site
  networkDeepGroup: Org
  networkDeep: Site
  holdingNear: Site
  holdingDeepGroup: Org
  holdingDeep: Site
  stakeholderNear: Site
  stakeholderDeepGroup: Org
  stakeholderDeep: Site
  stakeholderNetwork: Org
  notSourced: Site
  deactivatedBridge: Org
  networkBehind: Site
  holdingBehind: Site
  stakeholderBehind: Site
  networkExcluded: Excluded
  holdingExcluded: Excluded
  investorExcluded: Excluded
  stakeholderExcluded: Excluded
}

type Excluded = {
  sibling: Site
  dead: Org
  notSourced: Org
  orgIds: number[]
}

describeDb('integration: forward practice rollup scope', () => {
  let world: World
  let app: Express
  let idTokenSigningKey: KeyLike
  let r1Agent: ReturnType<typeof request.agent>
  let nAgent: ReturnType<typeof request.agent>
  let sAgent: ReturnType<typeof request.agent>
  let investorAgent: ReturnType<typeof request.agent>
  let networkAgent: ReturnType<typeof request.agent>
  let holdingAgent: ReturnType<typeof request.agent>
  let stakeholderAgent: ReturnType<typeof request.agent>

  beforeAll(async () => {
    world = await seedWorld()
    ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource))
    r1Agent = await login(world.r1User)
    nAgent = await login(world.nUser)
    sAgent = await login(world.sUser)
    investorAgent = await login(world.investorUser)
    networkAgent = await login(world.networkUser)
    holdingAgent = await login(world.holdingUser)
    stakeholderAgent = await login(world.stakeholderUser)
  })

  afterAll(async () => {
    if (world != null) await cleanupWorld(world.orgIds)
  })

  async function login(who: Caller): Promise<ReturnType<typeof request.agent>> {
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email: who.email,
      idTokenSigningKey,
      exchangeAuthorizationCode: vi.mocked(exchangeAuthorizationCode),
    })
    return agent
  }

  it('effective org N: resolvePracticeOrgs is P and Y, not Q or the company Y invests in', async () => {
    const ordered = [world.p.org, world.y].sort((a, b) => a.id - b.id)
    const rollup = await new VcpOrgRollupService(AppDataSource).resolvePracticeOrgs(world.n.id)
    expect(rollup).toEqual({
      orgIds: ordered.map((org) => org.id),
      orgSlugs: ordered.map((org) => org.slug),
    })
    expect(rollup.orgIds).not.toContain(world.q.org.id)
    expect(rollup.orgIds).not.toContain(world.further.id)
  })

  it('effective org R1: a sibling practiceSlug is 404 on the portfolio routes', async () => {
    for (const path of PORTFOLIO_PATHS) {
      const res = await r1Agent.get(path).query({ practiceSlug: world.r2p.org.slug })
      expectProblem(
        res,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
        world.r2p.org.name,
      )
    }
  })

  it('effective org N: Q practiceSlug is 404 on the portfolio routes', async () => {
    for (const path of PORTFOLIO_PATHS) {
      const res = await nAgent.get(path).query({ practiceSlug: world.q.org.slug })
      expectProblem(
        res,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
        world.q.org.name,
      )
    }
  })

  it('effective org R1: its own practice slug is 200 on portfolio month-to-date', async () => {
    const res = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ practiceSlug: world.r1p.org.slug })
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.locations.map((row: { locationSlug: string }) => row.locationSlug)).toContain(
      world.r1p.location.slug,
    )
  })

  it('effective org R1: a sibling location, operating unit, and tag are 404 on the dashboard and planner', async () => {
    const dashboard = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ locationId: world.r2p.location.id })
    expectProblem(
      dashboard,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const unit = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ operatingUnitSlug: world.r2p.unit.slug })
    expectProblem(
      unit,
      'Operating unit not found',
      'operatingUnitSlug is not part of this practice rollup',
      world.r2p.org.name,
    )

    const tag = await r1Agent
      .get('/api/financial/portfolio/month-to-date')
      .query({ tagSlug: world.r2p.tag.slug })
    expectProblem(
      tag,
      'Location tag not found',
      'tagSlug is not part of this practice rollup',
      world.r2p.org.name,
    )

    const plannerLocation = await r1Agent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', locationId: world.r2p.location.id })
    expectProblem(
      plannerLocation,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const plannerUnit = await r1Agent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', operatingUnitSlug: world.r2p.unit.slug })
    expectProblem(
      plannerUnit,
      'Operating unit not found',
      'operatingUnitSlug is not part of this practice rollup',
      world.r2p.org.name,
    )

    const plannerTag = await r1Agent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', tagSlug: world.r2p.tag.slug })
    expectProblem(
      plannerTag,
      'Location tag not found',
      'tagSlug is not part of this practice rollup',
      world.r2p.org.name,
    )
  })

  it('effective org N: Q locationId is 404 on the dashboard and planner', async () => {
    const dashboard = await nAgent
      .get('/api/financial/portfolio/month-to-date')
      .query({ locationId: world.q.location.id })
    expectProblem(
      dashboard,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.q.org.name,
    )

    const planner = await nAgent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', locationId: world.q.location.id })
    expectProblem(
      planner,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.q.org.name,
    )
  })

  it('effective org R1: its own location, operating unit, and tag are not 404', async () => {
    const checks: Array<Record<string, string | number>> = [
      { locationId: world.r1p.location.id },
      { operatingUnitSlug: world.r1p.unit.slug },
      { tagSlug: world.r1p.tag.slug },
    ]
    for (const query of checks) {
      const dashboard = await r1Agent.get('/api/financial/portfolio/month-to-date').query(query)
      expect(dashboard.status, JSON.stringify(dashboard.body)).toBe(200)
      const planner = await r1Agent
        .get('/api/vcp/planner/actuals')
        .query({ horizon: 'T3', ...query })
      expect(planner.status, JSON.stringify(planner.body)).toBe(200)
    }
  })

  it('effective org R1: a sibling locationId is 404 on portfolio worklist, ledger, and opportunity-visits', async () => {
    const worklist = await r1Agent.get('/api/financial/portfolio/worklist').query({
      kind: 'undelivered-devices',
      locationId: world.r2p.location.id,
    })
    expectProblem(
      worklist,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const ledger = await r1Agent.get('/api/financial/portfolio/ledger').query({
      kind: 'invoiced',
      locationId: world.r2p.location.id,
    })
    expectProblem(
      ledger,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )

    const visits = await r1Agent
      .get('/api/financial/portfolio/opportunity-visits')
      .query({ locationId: world.r2p.location.id })
    expectProblem(
      visits,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.r2p.org.name,
    )
  })

  it('effective org R1: the portfolio worklist includes R1P and excludes R2P', async () => {
    const res = await r1Agent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(res.status).toBe(200)
    const slugs = patientSlugs(res.body)
    expect(slugs).toContain(world.r1p.patientSlug)
    expect(slugs).not.toContain(world.r2p.patientSlug)
  })

  it('effective org N: the portfolio worklist includes P and excludes Q', async () => {
    const res = await nAgent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(res.status).toBe(200)
    const slugs = patientSlugs(res.body)
    expect(slugs).toContain(world.p.patientSlug)
    expect(slugs).not.toContain(world.q.patientSlug)
  })

  it('effective org N: portfolio month-to-date invoiced total is P and not Q', async () => {
    const res = await nAgent.get('/api/financial/portfolio/month-to-date')
    expect(res.status).toBe(200)
    expect(res.body.totals.invoicedCents).toBe(String(P_CENTS))
    expect(res.body.totals.invoicedCents).not.toBe(String(P_CENTS + Q_CENTS))
  })

  it('effective org R1: catalog, dashboard scope, actuals, and breakout exclude the sibling', async () => {
    await expectMembership(world.r1.id, [world.r1p], [world.r2p.org.slug])
  })

  it('effective org N: catalog, dashboard scope, actuals, and breakout include P and Y and exclude Q', async () => {
    await expectMembership(world.n.id, [world.p], [world.q.org.slug, world.further.slug], [world.y])
  })

  it('effective org R1: an allowed portfolio worklist read is audited without the patient name', async () => {
    const before = await worklistAudits(world.r1.id)
    const denied = await r1Agent
      .get('/api/financial/portfolio/worklist')
      .query({ practiceSlug: world.r2p.org.slug })
    expect(denied.status).toBe(404)
    expect(await worklistAudits(world.r1.id)).toBe(before)

    const allowed = await r1Agent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(allowed.status).toBe(200)

    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'financial_dashboard.worklist.read', effectiveOrgId: world.r1.id },
      order: { id: 'DESC' },
      take: 1,
    })
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows[0]!.details)).not.toContain(world.r1p.patientName)
    expect(await worklistAudits(world.r1.id)).toBe(before + 1)
  })

  it('effective org N: Y patient routes are 403 and P stays available', async () => {
    const before = await phiAudits(world.nUser.email)
    for (const kind of FINANCIAL_WORKLIST_KINDS) {
      const denied = await nAgent
        .get('/api/financial/portfolio/worklist')
        .query({ kind, practiceSlug: world.y.slug })
      expect(denied.status, JSON.stringify(denied.body)).toBe(403)
      expect(denied.body.type).toContain('phi-restricted-context')
    }
    const allowed = await nAgent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices', practiceSlug: world.p.org.slug })
    expect(allowed.status, JSON.stringify(allowed.body)).toBe(200)
    expect(patientSlugs(allowed.body)).toContain(world.p.patientSlug)
    expect(patientSlugs(allowed.body)).toContain(world.pUnattributedPatientSlug)
    const unscoped = await nAgent
      .get('/api/financial/portfolio/worklist')
      .query({ kind: 'undelivered-devices' })
    expect(unscoped.status, JSON.stringify(unscoped.body)).toBe(200)
    expect(patientSlugs(unscoped.body)).toContain(world.p.patientSlug)
    expect(patientSlugs(unscoped.body)).not.toContain(world.pUnattributedPatientSlug)
    expect(JSON.stringify(unscoped.body)).not.toContain(world.y.slug)
    const switched = await nAgent
      .get('/api/financial/portfolio/worklist')
      .set('X-Org-Context', world.y.slug)
      .query({ kind: 'undelivered-devices' })
    expect(switched.status, JSON.stringify(switched.body)).toBe(403)
    expect(switched.body.type).toContain('phi-restricted-context')
    for (const path of [
      `/api/financial/portfolio/worklist?kind=undelivered-devices&locationId=${world.p.location.id}`,
      `/api/financial/portfolio/ledger?kind=invoiced&locationId=${world.p.location.id}`,
      `/api/financial/portfolio/opportunity-visits?locationId=${world.p.location.id}`,
    ]) {
      const outside = await nAgent.get(path).set('X-Org-Context', world.y.slug)
      expect(outside.status, path).toBe(404)
      expect(outside.body.detail).toMatch(/locationId/)
    }
    expect((await phiAudits(world.nUser.email)).denied).toBe(before.denied)
  })

  it('effective org S: unscoped month-to-date is an empty 200', async () => {
    const res = await sAgent.get('/api/financial/portfolio/month-to-date')
    expect(res.status).toBe(200)
    expect(res.body.locations).toEqual([])
    const body = JSON.stringify(res.body)
    expect(body).not.toContain(world.p.org.slug)
    expect(body).not.toContain(world.q.org.slug)
  })

  it('effective org I: aggregates include the authorized tree and patient routes stay 403', async () => {
    const practiceRoute = await investorAgent.get('/api/financial/practice/month-to-date')
    expect(practiceRoute.status).toBe(403)

    const month = await investorAgent.get('/api/financial/portfolio/month-to-date')
    expect(month.status, JSON.stringify(month.body)).toBe(200)
    expect(month.body.totals).toMatchObject({
      invoicedCents: String(HELD_CENTS + DEEP_CENTS),
      deliveredCents: expect.any(String),
      deliveredUnverifiedCents: expect.any(String),
      collectedCents: expect.any(String),
      adjustmentCents: expect.any(String),
      draftPaymentsCents: expect.any(String),
      refundsCents: expect.any(String),
    })
    expect(month.body.daily.length).toBeGreaterThan(0)
    const body = JSON.stringify(month.body)
    expect(body).toContain(world.held.location.slug)
    expect(body).toContain(world.deepPractice.location.slug)
    expect(body).not.toContain(world.behindSupport.location.slug)
    expect(body).not.toContain(world.otherInvestorPractice.org.slug)
    expect(body).not.toContain(world.held.patientName)
    expect(body).not.toContain(world.deepPractice.patientName)
    const deepNode = month.body.nodes.find(
      (node: { kind: string; slug: string | null }) =>
        node.kind === 'practice' && node.slug === world.deepPractice.org.slug,
    )
    expect(deepNode?.parentId).toBe(`network:${world.deepGroup.slug}`)

    const forecast = await investorAgent.get('/api/financial/portfolio/forecast')
    expect(forecast.status, JSON.stringify(forecast.body)).toBe(200)
    expect(forecast.body.opportunityVisits).toEqual(expect.any(Array))
    expect(forecast.body.billingQueue).toEqual(expect.any(Array))
    expect(forecast.body.upcomingInvoiced).toEqual(expect.any(Array))
    expect(JSON.stringify(forecast.body)).not.toContain('patientSlug')
    expect(JSON.stringify(forecast.body)).not.toContain(world.deepPractice.patientName)

    const outside = await investorAgent
      .get('/api/financial/portfolio/month-to-date')
      .query({ practiceSlug: world.behindSupport.org.slug })
    expectProblem(
      outside,
      'Practice not found',
      'practiceSlug is not part of this practice rollup',
      world.behindSupport.org.name,
    )

    const before = await phiAudits(world.investorUser.email)
    for (const practice of [world.held, world.deepPractice]) {
      for (const kind of FINANCIAL_WORKLIST_KINDS) {
        const res = await investorAgent
          .get('/api/financial/portfolio/worklist')
          .query({ kind, practiceSlug: practice.org.slug })
        expect(res.status, JSON.stringify(res.body)).toBe(403)
        expect(res.body.type).toContain('phi-restricted-context')
      }
      for (const kind of FINANCIAL_LEDGER_KINDS) {
        const res = await investorAgent
          .get('/api/financial/portfolio/ledger')
          .query({ kind, practiceSlug: practice.org.slug })
        expect(res.status, JSON.stringify(res.body)).toBe(403)
        expect(res.body.type).toContain('phi-restricted-context')
      }
      const visits = await investorAgent
        .get('/api/financial/portfolio/opportunity-visits')
        .query({ practiceSlug: practice.org.slug })
      expect(visits.status, JSON.stringify(visits.body)).toBe(403)
      expect(visits.body.type).toContain('phi-restricted-context')
    }
    const unscoped = await investorAgent
      .get('/api/financial/portfolio/opportunity-visits')
      .query({ limit: '100' })
    expect(unscoped.status).toBe(403)
    const after = await phiAudits(world.investorUser.email)
    expect(after).toEqual(before)

    const switched = await investorAgent
      .get('/api/financial/portfolio/worklist')
      .set('X-Org-Context', world.deepGroup.slug)
      .query({ kind: 'undelivered-devices' })
    expect(switched.status, JSON.stringify(switched.body)).toBe(403)
    expect(switched.body.type).toContain('phi-restricted-context')
    expect(await phiAudits(world.investorUser.email)).toEqual(before)

    const planner = await investorAgent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', locationId: world.deepPractice.location.id })
    expect(planner.status, JSON.stringify(planner.body)).toBe(200)
    const plannerDenied = await investorAgent
      .get('/api/vcp/planner/actuals')
      .query({ horizon: 'T3', locationId: world.behindSupport.location.id })
    expectProblem(
      plannerDenied,
      'Location not found',
      'locationId is not part of this practice rollup',
      world.behindSupport.org.name,
    )

    const ops = await resolveOpsScope(AppDataSource, world.investor.id)
    expect(ops?.practices.map((practice) => practice.id) ?? []).not.toContain(
      world.deepPractice.org.id,
    )
    const grants = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
      world.investor.id,
      world.deepPractice.org.id,
      { isAdmin: true, isPlatformAdmin: false },
    )
    expect(grants).toEqual([])
  })

  it('a second investor is outside the tree and switches are denied both ways', async () => {
    for (const path of PORTFOLIO_PATHS) {
      const res = await investorAgent
        .get(path)
        .query({ practiceSlug: world.otherInvestorPractice.org.slug })
      expectProblem(
        res,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
        world.otherInvestorPractice.org.name,
      )
    }
    const denied = await investorAgent
      .get('/api/financial/portfolio/month-to-date')
      .set('X-Org-Context', world.otherInvestorPractice.org.slug)
    expect(denied.status).toBe(403)
    expect(denied.body.type).toContain('cross-org-denied')
    const other = await login(world.otherInvestorUser)
    const back = await other
      .get('/api/financial/portfolio/month-to-date')
      .set('X-Org-Context', world.investor.slug)
    expect(back.status).toBe(403)
    expect(back.body.type).toContain('cross-org-denied')
    const networkDenied = await networkAgent
      .get('/api/financial/portfolio/month-to-date')
      .set('X-Org-Context', world.otherInvestorPractice.org.slug)
    expect(networkDenied.status).toBe(403)
    expect(networkDenied.body.type).toContain('cross-org-denied')
    const rows = await AppDataSource.getRepository(AuditLog).find({
      where: { action: 'CROSS_ORG_DENIED' },
      order: { id: 'DESC' },
      take: 5,
    })
    expect(rows.length).toBeGreaterThanOrEqual(2)
    for (const row of rows) {
      expect(JSON.stringify(row.details)).not.toContain(world.otherInvestorPractice.patientName)
    }
  })

  it('each eligible role sees its tree past both caps and not someone else', async () => {
    const cases = [
      {
        home: world.networkHome,
        agent: networkAgent,
        email: world.networkUser.email,
        near: world.networkNear,
        group: world.networkDeepGroup,
        deep: world.networkDeep,
        behind: world.networkBehind,
        excluded: world.networkExcluded,
        patients: 'allow' as const,
      },
      {
        home: world.holdingHome,
        agent: holdingAgent,
        email: world.holdingUser.email,
        near: world.holdingNear,
        group: world.holdingDeepGroup,
        deep: world.holdingDeep,
        behind: world.holdingBehind,
        excluded: world.holdingExcluded,
        patients: 'allow' as const,
      },
      {
        home: world.investor,
        agent: investorAgent,
        email: world.investorUser.email,
        near: world.held,
        group: world.deepGroup,
        deep: world.deepPractice,
        behind: world.behindSupport,
        excluded: world.investorExcluded,
        patients: 'deny' as const,
      },
      {
        home: world.stakeholderHome,
        agent: stakeholderAgent,
        email: world.stakeholderUser.email,
        near: world.stakeholderNear,
        group: world.stakeholderDeepGroup,
        deep: world.stakeholderDeep,
        behind: world.stakeholderBehind,
        excluded: world.stakeholderExcluded,
        patients: 'deny' as const,
      },
    ]
    for (const item of cases) {
      const tree = await new VcpOrgRollupService(AppDataSource).authorizedFinancialTree(
        item.home.id,
      )
      expect(tree.orgIds, item.home.slug).toEqual(
        expect.arrayContaining([item.near.org.id, item.deep.org.id]),
      )
      expect(tree.parentByPracticeId.get(item.deep.org.id)).toBe(item.group.id)
      for (const absent of [
        item.behind.org.id,
        item.excluded.sibling.org.id,
        item.excluded.dead.id,
        item.excluded.notSourced.id,
        world.otherInvestorPractice.org.id,
      ]) {
        expect(tree.orgIds, item.home.slug).not.toContain(absent)
      }
      const scope = await resolveFinancialDashboardScope({
        req: { query: { practiceSlug: item.deep.org.slug } } as unknown as Request,
        res: problemSink().res,
        dataSource: AppDataSource,
        rollupService: new VcpOrgRollupService(AppDataSource),
        effectiveOrgId: item.home.id,
        nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
      })
      expect(scope.ok, item.home.slug).toBe(true)
      const entered = await item.agent
        .get('/api/financial/portfolio/month-to-date')
        .set('X-Org-Context', item.deep.org.slug)
      expect(entered.status, `${item.home.slug} ${JSON.stringify(entered.body)}`).toBe(200)
      for (const practice of [item.excluded.sibling, item.behind]) {
        const denied = await item.agent
          .get('/api/financial/portfolio/month-to-date')
          .query({ practiceSlug: practice.org.slug })
        expect(denied.status, item.home.slug).toBe(404)
      }
      const deadDenied = await item.agent
        .get('/api/financial/portfolio/month-to-date')
        .query({ practiceSlug: item.excluded.dead.slug })
      expect(deadDenied.status, item.home.slug).toBe(404)
      const notSourcedDenied = await item.agent
        .get('/api/financial/portfolio/month-to-date')
        .query({ practiceSlug: item.excluded.notSourced.slug })
      expect(notSourcedDenied.status, item.home.slug).toBe(404)
      const before = await phiAudits(item.email)
      const patients = await item.agent
        .get('/api/financial/portfolio/worklist')
        .query({ kind: 'undelivered-devices', practiceSlug: item.near.org.slug })
      const switchedPatients = await item.agent
        .get('/api/financial/portfolio/worklist')
        .set('X-Org-Context', item.group.slug)
        .query({ kind: 'undelivered-devices' })
      if (item.patients === 'allow') {
        expect(patients.status, JSON.stringify(patients.body)).toBe(200)
        expect(switchedPatients.status, JSON.stringify(switchedPatients.body)).toBe(200)
      } else {
        expect(patients.status, JSON.stringify(patients.body)).toBe(403)
        expect(patients.body.type).toContain('phi-restricted-context')
        expect(switchedPatients.status, JSON.stringify(switchedPatients.body)).toBe(403)
        expect(switchedPatients.body.type).toContain('phi-restricted-context')
        expect(await phiAudits(item.email)).toEqual(before)
      }
      const iwms = await new CrossOrgAccessResolver(AppDataSource).resolveAccess(
        item.home.id,
        item.deep.org.id,
        { isAdmin: true, isPlatformAdmin: false },
      )
      expect(iwms).toEqual([])
    }

    const twoRoots = await new VcpOrgRollupService(AppDataSource).resolvePracticeOrgs(
      world.investor.id,
    )
    expect(twoRoots.orgIds).toEqual(
      expect.arrayContaining([world.held.org.id, world.deepPractice.org.id]),
    )
  })

  it('a switch does not adopt another company stakeholder target', async () => {
    const atCompany = await stakeholderAgent
      .get('/api/financial/portfolio/month-to-date')
      .set('X-Org-Context', world.stakeholderNetwork.slug)
    expect(atCompany.status, JSON.stringify(atCompany.body)).toBe(200)
    expect(atCompany.body.totals.invoicedCents).toBe('0')
    expect(JSON.stringify(atCompany.body)).not.toContain('Unsourced Patient')
    const scoped = await stakeholderAgent
      .get('/api/financial/portfolio/month-to-date')
      .set('X-Org-Context', world.stakeholderNetwork.slug)
      .query({ practiceSlug: world.notSourced.org.slug })
    expect(scoped.status, JSON.stringify(scoped.body)).toBe(404)
    const direct = await stakeholderAgent
      .get('/api/financial/portfolio/month-to-date')
      .set('X-Org-Context', world.notSourced.org.slug)
    expect(direct.status, JSON.stringify(direct.body)).toBe(200)
    expect(direct.body.totals.invoicedCents).toBe('0')
    expect(JSON.stringify(direct.body)).not.toContain('Unsourced Patient')
  })

  it('an investor write is 403 and a network admin write on its own deep network is not', async () => {
    const investorLocation = await investorAgent
      .post('/api/locations')
      .set('X-Org-Context', world.deepGroup.slug)
      .send({})
    expect(investorLocation.status, JSON.stringify(investorLocation.body)).toBe(403)
    expect(investorLocation.body.type).toContain('cross-org-denied')
    const investorPlan = await investorAgent
      .post('/api/vcp/plans')
      .set('X-Org-Context', world.deepGroup.slug)
      .send({})
    expect(investorPlan.status, JSON.stringify(investorPlan.body)).toBe(403)
    expect(investorPlan.body.type).toContain('cross-org-denied')

    const networkLocation = await networkAgent
      .post('/api/locations')
      .set('X-Org-Context', world.networkDeepGroup.slug)
      .send({})
    expect(networkLocation.status, JSON.stringify(networkLocation.body)).toBe(400)
    expect(networkLocation.body.type).toContain('bad-request')
    expect(networkLocation.body.type).not.toContain('cross-org-denied')
    const networkPlan = await networkAgent
      .post('/api/vcp/plans')
      .set('X-Org-Context', world.networkDeepGroup.slug)
      .send({})
    expect(networkPlan.status, JSON.stringify(networkPlan.body)).toBe(400)
    expect(networkPlan.body.type).toContain('bad-request')
    expect(networkPlan.body.type).not.toContain('cross-org-denied')

    const stakeholderLocation = await stakeholderAgent
      .post('/api/locations')
      .set('X-Org-Context', world.stakeholderNear.org.slug)
      .send({})
    expect(stakeholderLocation.status, JSON.stringify(stakeholderLocation.body)).toBe(403)
    expect(stakeholderLocation.body.type).toContain('cross-org-denied')
    const stakeholderPlan = await stakeholderAgent
      .post('/api/vcp/plans')
      .set('X-Org-Context', world.stakeholderNear.org.slug)
      .send({})
    expect(stakeholderPlan.status, JSON.stringify(stakeholderPlan.body)).toBe(403)
    expect(stakeholderPlan.body.type).toContain('cross-org-denied')
    const families = [
      ['post', '/api/contacts'],
      ['post', '/api/vendors'],
      ['post', '/api/documents'],
      ['post', '/api/users'],
      ['delete', '/api/users/missing'],
      ['post', '/api/vcp/plans/missing/status'],
      ['delete', '/api/vcp/plans/missing'],
      ['post', '/api/vcp/plans/missing/groups'],
      ['patch', '/api/vcp/plans/missing/groups/missing'],
      ['delete', '/api/vcp/plans/missing/groups/missing'],
      ['post', '/api/vcp/plans/missing/units'],
      ['patch', '/api/vcp/plans/missing/units/missing'],
      ['delete', '/api/vcp/plans/missing/units/missing'],
      ['post', '/api/vcp/plans/missing/revisions'],
      ['delete', '/api/vcp/plans/missing/revisions/draft'],
      ['post', '/api/vcp/plans/missing/revisions/publish'],
      ['post', '/api/rpt/provider-assignments'],
      ['patch', '/api/cdr/appointment-types/missing'],
      ['post', '/api/workflows/assignments'],
      ['post', '/api/external-credentials'],
      ['post', '/api/marketing/support-lists'],
      ['patch', '/api/org-profile'],
    ] as const
    for (const [method, path] of families) {
      const denied = await investorAgent[method](path).send({})
      expect(denied.status, path).toBe(403)
      expect(denied.body.type, path).toContain('cross-org-denied')
      const subtree = await stakeholderAgent[method](path)
        .set('X-Org-Context', world.stakeholderNear.org.slug)
        .send({})
      expect(subtree.status, path).toBe(403)
      expect(subtree.body.type, path).toContain('cross-org-denied')
    }
    const simulation = await investorAgent.post('/api/archimedes/simulate').send({})
    expect(simulation.status).not.toBe(403)
    expect(simulation.body.type ?? '').not.toContain('cross-org-denied')
  })
})

function issuedInCurrentCivilMonth(): Date {
  const wall = wallPartsInZone(new Date(), ZONE)
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day, 12, 0, 0))
}

function patientSlugs(body: { items?: Array<{ patientSlug?: string }> }): string[] {
  return (body.items ?? [])
    .map((row) => row.patientSlug)
    .filter((slug): slug is string => slug != null)
}

function expectProblem(
  res: request.Response,
  title: string,
  detail: string,
  hiddenName: string,
): void {
  expect(res.status).toBe(404)
  expect(res.body).toMatchObject({ title, detail })
  expect(JSON.stringify(res.body)).not.toContain(hiddenName)
}

async function worklistAudits(effectiveOrgId: number): Promise<number> {
  return AppDataSource.getRepository(AuditLog).count({
    where: { action: 'financial_dashboard.worklist.read', effectiveOrgId },
  })
}

async function expectMembership(
  focusOrgId: number,
  included: Site[],
  excludedSlugs: string[],
  also: Array<{ id: number; slug: string }> = [],
): Promise<void> {
  const ordered = [...included.map((site) => site.org), ...also].sort((a, b) => a.id - b.id)
  const rollup = new VcpOrgRollupService(AppDataSource)
  const catalog = await loadFinancialCatalog(AppDataSource, rollup, focusOrgId, new Date())
  expect(catalog.orgIds).toEqual(ordered.map((org) => org.id))

  for (const site of included) {
    const allowed = await resolveFinancialDashboardScope({
      req: { query: { practiceSlug: site.org.slug } } as unknown as Request,
      res: problemSink().res,
      dataSource: AppDataSource,
      rollupService: rollup,
      effectiveOrgId: focusOrgId,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
    })
    expect(allowed.ok).toBe(true)
    if (allowed.ok) expect(allowed.focusOrgId).toBe(site.org.id)
  }

  for (const slug of excludedSlugs) {
    const sink = problemSink()
    const denied = await resolveFinancialDashboardScope({
      req: { query: { practiceSlug: slug } } as unknown as Request,
      res: sink.res,
      dataSource: AppDataSource,
      rollupService: rollup,
      effectiveOrgId: focusOrgId,
      nonclinicalScope: UNRESTRICTED_NONCLINICAL_SCOPE,
    })
    expect(denied).toEqual({ ok: false })
    expect(sink.sent).toMatchObject({
      status: 404,
      body: {
        title: 'Practice not found',
        detail: 'practiceSlug is not part of this practice rollup',
      },
    })
  }

  const actuals = await createVcpPlannerActualsService(AppDataSource).getActuals(focusOrgId, 'T3')
  expect(actuals.practiceOrgSlugs).toEqual(ordered.map((org) => org.slug))
  expect(excludedSlugs.every((slug) => !actuals.practiceOrgSlugs.includes(slug))).toBe(true)

  const breakout = await createVcpPlannerBreakoutService(AppDataSource).getBreakout(
    focusOrgId,
    'T3',
    null,
  )
  const practiceSlugs = breakout.nodes
    .filter((node) => node.kind === 'practice')
    .map((node) => node.slug)
  expect(practiceSlugs).toEqual(expect.arrayContaining(included.map((site) => site.org.slug)))
  for (const slug of excludedSlugs) {
    expect(practiceSlugs).not.toContain(slug)
  }
}

function problemSink(): {
  res: Response
  sent: { status?: number; body?: { title?: string; detail?: string } }
} {
  const sent: { status?: number; body?: { title?: string; detail?: string } } = {}
  const res = {
    status(code: number) {
      sent.status = code
      return this
    },
    type() {
      return this
    },
    json(body: { title?: string; detail?: string }) {
      sent.body = body
      return this
    },
  }
  return { res: res as unknown as Response, sent }
}

async function seedWorld(): Promise<World> {
  const label = generateSlug()
  const sys = await seedOrg(AppDataSource, { name: `Rollup ${label} sys`, type: 0 })
  process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)

  const h = await seedOrg(AppDataSource, { name: `Rollup ${label} holding`, type: NETWORK })
  const r1 = await seedOrg(AppDataSource, { name: `Rollup ${label} region one`, type: NETWORK })
  const r2 = await seedOrg(AppDataSource, { name: `Rollup ${label} region two`, type: NETWORK })
  const n = await seedOrg(AppDataSource, { name: `Rollup ${label} network`, type: NETWORK })
  const s = await seedOrg(AppDataSource, { name: `Rollup ${label} support`, type: SUPPORT_SERVICE })
  const m = await seedOrg(AppDataSource, { name: `Rollup ${label} other network`, type: NETWORK })

  const r1p = await seedSite(`R1 practice ${label}`, 33_300, 'Quinlan North')
  const r2p = await seedSite(`R2 practice ${label}`, 44_400, 'Sibling West')
  const p = await seedSite(`P practice ${label}`, P_CENTS, 'Portfolio East')
  const pUnattributedPatientSlug = await seedUnattributedDevice(p.org.id, 'Portfolio Unassigned')
  const q = await seedSite(`Q practice ${label}`, Q_CENTS, 'Tenant South')
  const y = await seedOrg(AppDataSource, { name: `Y practice ${label}`, type: PRACTICE })
  const further = await seedOrg(AppDataSource, { name: `Y further ${label}`, type: PRACTICE })

  const links = [
    seedRelationship(AppDataSource, { sourceOrgId: h.id, targetOrgId: r1.id, context: HOLDING }),
    seedRelationship(AppDataSource, { sourceOrgId: h.id, targetOrgId: r2.id, context: HOLDING }),
    seedRelationship(AppDataSource, {
      sourceOrgId: r1.id,
      targetOrgId: r1p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, {
      sourceOrgId: r2.id,
      targetOrgId: r2p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, {
      sourceOrgId: n.id,
      targetOrgId: p.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, { sourceOrgId: s.id, targetOrgId: p.org.id, context: SUPPORT }),
    seedRelationship(AppDataSource, { sourceOrgId: s.id, targetOrgId: q.org.id, context: SUPPORT }),
    seedRelationship(AppDataSource, {
      sourceOrgId: m.id,
      targetOrgId: q.org.id,
      context: PORTFOLIO,
    }),
    seedRelationship(AppDataSource, { sourceOrgId: n.id, targetOrgId: y.id, context: STAKEHOLDER }),
    seedRelationship(AppDataSource, {
      sourceOrgId: y.id,
      targetOrgId: further.id,
      context: STAKEHOLDER,
    }),
  ]
  await Promise.all(links)

  const investor = await seedOrg(AppDataSource, {
    name: `Rollup ${label} investor`,
    type: INVESTOR,
  })
  const heldParent = await seedOrg(AppDataSource, {
    name: `Rollup ${label} held parent`,
    type: NETWORK,
  })
  const held = await seedSite(`Held practice ${label}`, HELD_CENTS, 'Held North')
  await seedRelationship(AppDataSource, {
    sourceOrgId: heldParent.id,
    targetOrgId: held.org.id,
    context: PORTFOLIO,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: investor.id,
    targetOrgId: held.org.id,
    context: STAKEHOLDER,
  })
  const invested = await seedOrg(AppDataSource, { name: `Rollup ${label} invested`, type: NETWORK })
  await seedRelationship(AppDataSource, {
    sourceOrgId: investor.id,
    targetOrgId: invested.id,
    context: STAKEHOLDER,
  })
  const deep = await seedPastCap(invested.id, `Investor deep ${label}`, DEEP_CENTS, BLOCKED_CENTS)
  const investorExcluded = await seedExcluded(invested.id, deep.group.id, `Investor ${label}`)
  const otherInvestor = await seedOrg(AppDataSource, {
    name: `Rollup ${label} investor two`,
    type: INVESTOR,
  })
  const otherInvestorPractice = await seedSite(`Other investor ${label}`, 8_100, 'Other East')
  await seedRelationship(AppDataSource, {
    sourceOrgId: otherInvestor.id,
    targetOrgId: otherInvestorPractice.org.id,
    context: STAKEHOLDER,
  })

  const networkHome = await seedOrg(AppDataSource, {
    name: `Rollup ${label} portfolio home`,
    type: NETWORK,
  })
  networkHome.isPracticeGroup = true
  await AppDataSource.getRepository(Org).save(networkHome)
  const networkNear = await seedBarePractice(`Portfolio near ${label}`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: networkHome.id,
    targetOrgId: networkNear.org.id,
    context: PORTFOLIO,
  })
  const networkDeep = await seedPastCap(networkHome.id, `Portfolio deep ${label}`, 0, 0)
  const networkExcluded = await seedExcluded(
    networkHome.id,
    networkDeep.group.id,
    `Portfolio ${label}`,
  )

  const holdingHome = await seedOrg(AppDataSource, {
    name: `Rollup ${label} holding home`,
    type: NETWORK,
  })
  holdingHome.isPracticeGroup = true
  await AppDataSource.getRepository(Org).save(holdingHome)
  const holdingNear = await seedBarePractice(`Holding near ${label}`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: holdingHome.id,
    targetOrgId: holdingNear.org.id,
    context: PORTFOLIO,
  })
  const holdingDeep = await seedPastCap(holdingHome.id, `Holding deep ${label}`, 0, 0)
  const holdingExcluded = await seedExcluded(
    holdingHome.id,
    holdingDeep.group.id,
    `Holding ${label}`,
  )

  const stakeholderHome = await seedOrg(AppDataSource, {
    name: `Rollup ${label} stakeholder home`,
    type: NETWORK,
  })
  const stakeholderNearParent = await seedOrg(AppDataSource, {
    name: `Rollup ${label} near parent`,
    type: NETWORK,
  })
  const stakeholderNear = await seedBarePractice(`Stakeholder near ${label}`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderNearParent.id,
    targetOrgId: stakeholderNear.org.id,
    context: PORTFOLIO,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderHome.id,
    targetOrgId: stakeholderNear.org.id,
    context: STAKEHOLDER,
  })
  const stakeholderNetwork = await seedOrg(AppDataSource, {
    name: `Rollup ${label} stakeholder network`,
    type: NETWORK,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderHome.id,
    targetOrgId: stakeholderNetwork.id,
    context: STAKEHOLDER,
  })
  const stakeholderDeep = await seedPastCap(
    stakeholderNetwork.id,
    `Stakeholder deep ${label}`,
    0,
    0,
  )
  const stakeholderExcluded = await seedExcluded(
    stakeholderNetwork.id,
    stakeholderDeep.group.id,
    `Stakeholder ${label}`,
  )
  const notSourced = await seedSite(`Not sourced ${label}`, 8_100, 'Unsourced Patient')
  await seedRelationship(AppDataSource, {
    sourceOrgId: stakeholderNetwork.id,
    targetOrgId: notSourced.org.id,
    context: STAKEHOLDER,
  })
  const dead = await seedOrg(AppDataSource, { name: `Deactivated hop ${label}`, type: NETWORK })
  await AppDataSource.getRepository(Org).update(dead.id, {
    deactivatedAt: new Date('2020-01-01T00:00:00.000Z'),
  })
  const deactivatedBridge = await seedOrg(AppDataSource, {
    name: `Behind deactivated ${label}`,
    type: PRACTICE,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: networkHome.id,
    targetOrgId: dead.id,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: dead.id,
    targetOrgId: deactivatedBridge.id,
    context: PORTFOLIO,
  })

  const grantIds = [
    r1.id,
    n.id,
    s.id,
    investor.id,
    otherInvestor.id,
    networkHome.id,
    holdingHome.id,
    stakeholderHome.id,
  ]
  for (const orgId of grantIds) {
    await grant(orgId, 'financial.dashboard.practice')
    await grant(orgId, 'financial.dashboard.portfolio')
    await grant(orgId, 'vcp.planner')
  }
  await grant(investor.id, 'operational.facilities.manage')
  await grant(networkHome.id, 'operational.facilities.manage')
  await grant(stakeholderHome.id, 'operational.facilities.manage')

  const r1User = await seedCaller(r1.id, 'r1')
  const nUser = await seedCaller(n.id, 'n')
  const sUser = await seedCaller(s.id, 's')
  const investorUser = await seedCaller(investor.id, 'investor')
  const otherInvestorUser = await seedCaller(otherInvestor.id, 'investor-two')
  const networkUser = await seedCaller(networkHome.id, 'portfolio')
  const holdingUser = await seedCaller(holdingHome.id, 'holding')
  const stakeholderUser = await seedCaller(stakeholderHome.id, 'stakeholder')

  return {
    orgIds: [
      sys.id,
      h.id,
      r1.id,
      r2.id,
      n.id,
      s.id,
      m.id,
      r1p.org.id,
      r2p.org.id,
      p.org.id,
      q.org.id,
      y.id,
      further.id,
      investor.id,
      heldParent.id,
      held.org.id,
      invested.id,
      ...deep.orgIds,
      ...investorExcluded.orgIds,
      otherInvestor.id,
      otherInvestorPractice.org.id,
      networkHome.id,
      networkNear.org.id,
      ...networkDeep.orgIds,
      ...networkExcluded.orgIds,
      holdingHome.id,
      holdingNear.org.id,
      ...holdingDeep.orgIds,
      ...holdingExcluded.orgIds,
      stakeholderHome.id,
      stakeholderNearParent.id,
      stakeholderNear.org.id,
      stakeholderNetwork.id,
      ...stakeholderDeep.orgIds,
      ...stakeholderExcluded.orgIds,
      notSourced.org.id,
      dead.id,
      deactivatedBridge.id,
    ],
    r1,
    n,
    s,
    r1p,
    r2p,
    p,
    pUnattributedPatientSlug,
    q,
    y,
    further,
    investor,
    held,
    deepGroup: deep.group,
    deepPractice: deep.practice,
    behindSupport: deep.behindSupport,
    otherInvestorPractice,
    r1User,
    nUser,
    sUser,
    investorUser,
    otherInvestorUser,
    networkUser,
    holdingUser,
    stakeholderUser,
    networkHome,
    holdingHome,
    stakeholderHome,
    networkNear,
    networkDeepGroup: networkDeep.group,
    networkDeep: networkDeep.practice,
    holdingNear,
    holdingDeepGroup: holdingDeep.group,
    holdingDeep: holdingDeep.practice,
    stakeholderNear,
    stakeholderDeepGroup: stakeholderDeep.group,
    stakeholderDeep: stakeholderDeep.practice,
    stakeholderNetwork,
    notSourced,
    deactivatedBridge,
    networkBehind: networkDeep.behindSupport,
    holdingBehind: holdingDeep.behindSupport,
    stakeholderBehind: stakeholderDeep.behindSupport,
    networkExcluded,
    holdingExcluded,
    investorExcluded,
    stakeholderExcluded,
  }
}

async function seedExcluded(
  anchorId: number,
  descendantId: number,
  label: string,
): Promise<Excluded> {
  const parent = await seedOrg(AppDataSource, { name: `${label} sibling parent`, type: NETWORK })
  const region = await seedOrg(AppDataSource, { name: `${label} sibling region`, type: NETWORK })
  region.isPracticeGroup = true
  await AppDataSource.getRepository(Org).save(region)
  const sibling = await seedBarePractice(`${label} sibling`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: parent.id,
    targetOrgId: anchorId,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: parent.id,
    targetOrgId: region.id,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: region.id,
    targetOrgId: sibling.org.id,
    context: PORTFOLIO,
  })
  const dead = await seedOrg(AppDataSource, { name: `${label} dead hop`, type: NETWORK })
  await AppDataSource.getRepository(Org).update(dead.id, {
    deactivatedAt: new Date('2020-01-01T00:00:00.000Z'),
  })
  const deadPractice = await seedOrg(AppDataSource, {
    name: `${label} dead practice`,
    type: PRACTICE,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: anchorId,
    targetOrgId: dead.id,
    context: HOLDING,
  })
  await seedRelationship(AppDataSource, {
    sourceOrgId: dead.id,
    targetOrgId: deadPractice.id,
    context: PORTFOLIO,
  })
  const notSourced = await seedOrg(AppDataSource, { name: `${label} not sourced`, type: PRACTICE })
  await seedRelationship(AppDataSource, {
    sourceOrgId: descendantId,
    targetOrgId: notSourced.id,
    context: STAKEHOLDER,
  })
  return {
    sibling,
    dead: deadPractice,
    notSourced,
    orgIds: [parent.id, region.id, sibling.org.id, dead.id, deadPractice.id, notSourced.id],
  }
}

async function phiAudits(email: string): Promise<{ reads: number; denied: number }> {
  const user = await AppDataSource.getRepository(User).findOneOrFail({ where: { email } })
  const rows = (await AppDataSource.query(
    `SELECT action, COUNT(*) AS n FROM audit_log
     WHERE actor_user_id = ? AND action IN (?, ?, ?, ?)
     GROUP BY action`,
    [
      user.id,
      'financial_dashboard.worklist.read',
      'financial_dashboard.ledger.read',
      'financial_dashboard.opportunity_visits.read',
      'PHI_ACCESS_DENIED',
    ],
  )) as Array<{ action: string; n: number | string }>
  let reads = 0
  let denied = 0
  for (const row of rows) {
    const count = Number(row.n)
    if (row.action === 'PHI_ACCESS_DENIED') denied += count
    else reads += count
  }
  return { reads, denied }
}

async function seedPastCap(
  fromOrgId: number,
  label: string,
  practiceCents: number,
  blockedCents: number,
): Promise<{ orgIds: number[]; group: Org; practice: Site; behindSupport: Site }> {
  const orgIds: number[] = []
  let previous = fromOrgId
  let group: Org | null = null
  // Six holding hops, then the portfolio edge: seven edges. The ops walk stops
  // before expanding depth 5, and resolveAccess records a target only from a
  // node it has already enqueued (depth ≤ 5), so this practice is past both caps.
  for (let hop = 0; hop < 6; hop += 1) {
    const node = await seedOrg(AppDataSource, { name: `${label} hop ${hop}`, type: NETWORK })
    if (hop === 5) {
      node.isPracticeGroup = true
      await AppDataSource.getRepository(Org).save(node)
      group = node
    }
    await seedRelationship(AppDataSource, {
      sourceOrgId: previous,
      targetOrgId: node.id,
      context: HOLDING,
    })
    previous = node.id
    orgIds.push(node.id)
  }
  if (group == null) throw new Error('past-cap chain did not name a practice group')
  const practice =
    practiceCents > 0
      ? await seedSite(`${label} practice`, practiceCents, 'Deep Practice')
      : await seedBarePractice(`${label} practice`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: group.id,
    targetOrgId: practice.org.id,
    context: PORTFOLIO,
  })
  const support = await seedOrg(AppDataSource, { name: `${label} support`, type: SUPPORT_SERVICE })
  await seedRelationship(AppDataSource, {
    sourceOrgId: group.id,
    targetOrgId: support.id,
    context: HOLDING,
  })
  const behindSupport =
    blockedCents > 0
      ? await seedSite(`${label} blocked`, blockedCents, 'Blocked Practice')
      : await seedBarePractice(`${label} blocked`)
  await seedRelationship(AppDataSource, {
    sourceOrgId: support.id,
    targetOrgId: behindSupport.org.id,
    context: PORTFOLIO,
  })
  orgIds.push(practice.org.id, support.id, behindSupport.org.id)
  return { orgIds, group, practice, behindSupport }
}

async function seedBarePractice(name: string): Promise<Site> {
  const org = await seedOrg(AppDataSource, { name, type: PRACTICE })
  const unit = new OperatingUnit()
  unit.orgId = org.id
  unit.name = `${name} unit`
  unit.code = null
  unit.deactivatedAt = null
  const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)
  const location = new Location()
  location.orgId = org.id
  location.name = `${name} clinic`
  location.type = 'clinic'
  location.timeZone = ZONE
  location.internalCode = generateSlug()
  location.operatingUnitId = savedUnit.id
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)
  const tag = new LocationTag()
  tag.orgId = org.id
  tag.name = `${name} tag`
  tag.deactivatedAt = null
  const savedTag = await AppDataSource.getRepository(LocationTag).save(tag)
  return {
    org,
    location: savedLocation,
    unit: savedUnit,
    tag: savedTag,
    patientSlug: '',
    patientName: name,
  }
}

async function seedCaller(orgId: number, local: string): Promise<Caller> {
  const domain = `${generateSlug()}.rollup-${local}.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const email = `${local}@${domain}`
  await seedUser(AppDataSource, { orgId, email, isAdmin: true })
  return { email }
}

async function grant(orgId: number, featureKey: FeatureKey): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const existing = await repo.findOne({ where: { orgId, roleKey: 'org_admin', featureKey } })
  if (existing == null) {
    const row = new OrgFeatureGrant()
    row.orgId = orgId
    row.roleKey = 'org_admin'
    row.featureKey = featureKey
    row.enabled = true
    await repo.save(row)
    return
  }
  if (!existing.enabled) {
    existing.enabled = true
    await repo.save(existing)
  }
}

async function seedUnattributedDevice(orgId: number, patientName: string): Promise<string> {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.importMechanism = 2
  run.sourceRef = 'practice-rollup-scope'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
  const cap = new CdrSourceCapture()
  cap.orgId = orgId
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
  const [givenName, familyName] = patientName.split(' ')
  const patient = new CdrPatient()
  patient.orgId = orgId
  patient.sourceCaptureId = savedCap.id
  patient.givenName = givenName ?? patientName
  patient.familyName = familyName ?? 'Rollup'
  patient.displayFullName = patientName
  patient.ehrSystem = null
  patient.ehrId = null
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
  const invoice = new CdrInvoice()
  invoice.orgId = orgId
  invoice.patientId = savedPatient.id
  invoice.locationId = null
  invoice.sourceCaptureId = savedCap.id
  invoice.status = null
  invoice.issuedAt = issuedInCurrentCivilMonth()
  invoice.totalAmountCents = '0'
  invoice.deactivatedAt = null
  const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)
  const line = new CdrLineItem()
  line.orgId = orgId
  line.invoiceId = savedInvoice.id
  line.sourceCaptureId = savedCap.id
  line.description = 'Fixture hearing aid'
  line.typeCode = 'HAID'
  line.quantity = '1'
  line.totalAmountCents = '0'
  line.deliveredAt = null
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)
  return savedPatient.slug
}

async function seedSite(name: string, cents: number, patientName: string): Promise<Site> {
  const org = await seedOrg(AppDataSource, { name, type: PRACTICE, isHipaaCe: true })
  const run = new CdrIngestionRun()
  run.orgId = org.id
  run.importMechanism = 2
  run.sourceRef = 'practice-rollup-scope'
  run.startedAt = new Date()
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const cap = new CdrSourceCapture()
  cap.orgId = org.id
  cap.firstRunId = savedRun.id
  cap.lastRunId = savedRun.id
  cap.ehrSystem = 1
  cap.ehrRecordKind = 'invoice'
  cap.ehrRecordId = generateSlug()
  cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
  cap.hashVersion = 1
  cap.rawPayload = {}
  cap.firstSeenAt = new Date()
  cap.lastSeenAt = new Date()
  const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)

  const unit = new OperatingUnit()
  unit.orgId = org.id
  unit.name = `${name} unit`
  unit.code = null
  unit.deactivatedAt = null
  const savedUnit = await AppDataSource.getRepository(OperatingUnit).save(unit)

  const location = new Location()
  location.orgId = org.id
  location.name = `${name} clinic`
  location.type = 'clinic'
  location.timeZone = ZONE
  location.internalCode = generateSlug()
  location.operatingUnitId = savedUnit.id
  location.deactivatedAt = null
  const savedLocation = await AppDataSource.getRepository(Location).save(location)

  const tag = new LocationTag()
  tag.orgId = org.id
  tag.name = `${name} tag`
  tag.deactivatedAt = null
  const savedTag = await AppDataSource.getRepository(LocationTag).save(tag)
  const assignment = new LocationTagAssignment()
  assignment.locationTagId = savedTag.id
  assignment.locationId = savedLocation.id
  await AppDataSource.getRepository(LocationTagAssignment).save(assignment)

  const [givenName, familyName] = patientName.split(' ')
  const patient = new CdrPatient()
  patient.orgId = org.id
  patient.sourceCaptureId = savedCap.id
  patient.givenName = givenName ?? patientName
  patient.familyName = familyName ?? 'Rollup'
  patient.displayFullName = patientName
  patient.ehrSystem = null
  patient.ehrId = null
  patient.deactivatedAt = null
  const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)

  const invoice = new CdrInvoice()
  invoice.orgId = org.id
  invoice.patientId = savedPatient.id
  invoice.locationId = savedLocation.id
  invoice.sourceCaptureId = savedCap.id
  invoice.status = null
  invoice.issuedAt = issuedInCurrentCivilMonth()
  invoice.totalAmountCents = String(cents)
  invoice.deactivatedAt = null
  const savedInvoice = await AppDataSource.getRepository(CdrInvoice).save(invoice)

  const line = new CdrLineItem()
  line.orgId = org.id
  line.invoiceId = savedInvoice.id
  line.sourceCaptureId = savedCap.id
  line.description = 'Fixture hearing aid'
  line.typeCode = 'HAID'
  line.quantity = '1'
  line.totalAmountCents = String(cents)
  line.deliveredAt = null
  line.deactivatedAt = null
  await AppDataSource.getRepository(CdrLineItem).save(line)

  return {
    org,
    location: savedLocation,
    unit: savedUnit,
    tag: savedTag,
    patientSlug: savedPatient.slug,
    patientName,
  }
}

async function cleanupWorld(orgIds: number[]): Promise<void> {
  if (!AppDataSource.isInitialized || orgIds.length === 0) return
  await AppDataSource.query(
    `DELETE h FROM rpt_location_monthly_hours h
     INNER JOIN location l ON l.id = h.location_id
     WHERE l.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE a FROM rpt_provider_location_assignment a
     INNER JOIN location l ON l.id = a.location_id
     WHERE l.org_id IN (?)`,
    [orgIds],
  )
  await AppDataSource.query(
    `DELETE a FROM location_tag_assignment a
     INNER JOIN location_tag t ON t.id = a.location_tag_id
     WHERE t.org_id IN (?)`,
    [orgIds],
  )
  for (const table of [
    'cdr_line_item',
    'cdr_invoice',
    'cdr_patient',
    'cdr_source_capture',
    'cdr_ingestion_run',
    'location',
    'operating_unit',
    'location_tag',
  ]) {
    await AppDataSource.query(`DELETE FROM ${table} WHERE org_id IN (?)`, [orgIds])
  }
}
