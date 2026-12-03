import request from 'supertest'
import type { Express } from 'express'
import type { KeyLike } from 'jose'
import type { Request, Response } from 'express'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import {
  FINANCIAL_LEDGER_KINDS,
  FINANCIAL_WORKLIST_KINDS,
  generateSlug,
  type FeatureKey,
} from '@quiver/types'
import type { CreateAppOptions } from '../../../apps/api/src/app'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { backfillFinancialPersonAssignments } from '../../../apps/api/src/migrations/1745645100149-FinancialPersonAssignmentBackfill'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { CdrEhrUser } from '../../../apps/api/src/entities/CdrEhrUser'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrInvoice } from '../../../apps/api/src/entities/CdrInvoice'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { UNRESTRICTED_NONCLINICAL_SCOPE } from '../../../apps/api/src/services/authz/resolveNonclinicalScope'
import { loadFinancialCatalog } from '../../../apps/api/src/services/financial/financialCatalog'
import { resolveFinancialDashboardScope } from '../../../apps/api/src/services/financial/financialDashboardScope'
import { createVcpPlannerActualsService } from '../../../apps/api/src/services/vcp/vcpPlannerActualsService'
import { createVcpPlannerBreakoutService } from '../../../apps/api/src/services/vcp/vcpPlannerBreakoutService'
import { CrossOrgAccessResolver } from '../../../apps/api/src/services/authz/CrossOrgAccessResolver'
import { resolveOpsScope } from '../../../apps/api/src/services/operational/resolveOpsScope'
import { VcpOrgRollupService } from '../../../apps/api/src/services/vcp/vcpOrgRollupService'
import { User } from '../../../apps/api/src/entities/User'
import { VcpPlan } from '../../../apps/api/src/entities/VcpPlan'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import {
  cleanupWorld,
  DEEP_CENTS,
  HELD_CENTS,
  P_CENTS,
  Q_CENTS,
  seedWorld,
  type Caller,
  type World,
} from '../helpers/rollupWorld'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedUser } from '../seed'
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

const documentStorage = {
  getExpiresInSeconds: () => 60,
  presignPost: async () => ({ url: 'https://documents.test/post', fields: { key: 'k' } }),
  presignGet: async () => 'https://documents.test/get',
  headObject: async () => ({ exists: false, contentLength: null, contentType: null }),
  openObjectRead: async () => null,
} as NonNullable<CreateAppOptions['documentStorage']>

const PORTFOLIO_PATHS = [
  '/api/financial/portfolio/month-to-date',
  '/api/financial/portfolio/forecast',
  '/api/financial/portfolio/worklist',
  '/api/financial/portfolio/ledger',
  '/api/financial/portfolio/opportunity-visits',
] as const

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

  let previousAuditOrg: string | undefined

  beforeAll(async () => {
    previousAuditOrg = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
    try {
      world = await seedWorld()
      ;({ app, idTokenSigningKey } = await createIntegrationApp(AppDataSource, {
        documentStorage,
      }))
      r1Agent = await login(world.r1User)
      nAgent = await login(world.nUser)
      sAgent = await login(world.sUser)
      investorAgent = await login(world.investorUser)
      networkAgent = await login(world.networkUser)
      holdingAgent = await login(world.holdingUser)
      stakeholderAgent = await login(world.stakeholderUser)
    } catch (err) {
      if (world != null) await cleanupWorld(world.orgIds)
      throw err
    }
  })

  afterAll(async () => {
    try {
      if (world != null) await cleanupWorld(world.orgIds)
    } finally {
      if (previousAuditOrg == null) delete process.env.AUTH_SYSTEM_AUDIT_ORG_ID
      else process.env.AUTH_SYSTEM_AUDIT_ORG_ID = previousAuditOrg
    }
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
    for (const path of [
      '/api/financial/practice/month-to-date',
      '/api/financial/practice/forecast',
      '/api/financial/practice/worklist',
      '/api/financial/practice/ledger',
      '/api/financial/practice/opportunity-visits',
    ]) {
      const invoicesBefore = await AppDataSource.getRepository(CdrInvoice).count({
        where: { orgId: world.held.org.id },
      })
      const practiceRoute = await investorAgent.get(path)
      expect(practiceRoute.status, path).toBe(403)
      expect(
        await AppDataSource.getRepository(CdrInvoice).count({
          where: { orgId: world.held.org.id },
        }),
      ).toBe(invoicesBefore)
    }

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
    expect(grants).toEqual([
      expect.objectContaining({
        targetOrgId: world.deepPractice.org.id,
        stakeholderOnly: true,
        canAccessPhi: false,
      }),
    ])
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
        principal: testPrincipal({ userId: 1, orgId: item.home.id }),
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
      expect(iwms).toEqual([
        expect.objectContaining({
          targetOrgId: item.deep.org.id,
          stakeholderOnly: item.patients === 'deny',
          canAccessPhi: item.patients === 'allow',
        }),
      ])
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
    const plan = await networkAgent.post('/api/vcp/plans').send({
      name: 'Writable network plan',
      kind: 'calculator',
      startDate: '2026-01-01',
      projectionMonths: 12,
    })
    expect(plan.status, JSON.stringify(plan.body)).toBe(201)
    const planSlug = plan.body.slug as string
    const plans = AppDataSource.getRepository(VcpPlan)
    const investorOwnedPlan = await plans.save(
      plans.create({
        orgId: world.deepGroup.id,
        name: 'Investor network plan',
        status: 'draft',
        kind: 'calculator',
        startDate: '2026-01-01',
        projectionMonths: 12,
      }),
    )
    const subtreePlan = await plans.save(
      plans.create({
        orgId: world.stakeholderNetwork.id,
        name: 'Stakeholder subtree plan',
        status: 'draft',
        kind: 'calculator',
        startDate: '2026-01-01',
        projectionMonths: 12,
      }),
    )
    const plannerFamilies = [
      ['post', 'status', { status: 'in_review' }, 200],
      ['post', 'groups', { name: 'Region' }, 201],
      ['post', 'units', { label: 'Clinic' }, 201],
    ] as const
    for (const [method, suffix, body, ok] of plannerFamilies) {
      const networkPath = `/api/vcp/plans/${planSlug}/${suffix}`
      await expectPlannerWriteDenied(
        investorAgent,
        stakeholderAgent,
        world,
        method,
        `/api/vcp/plans/${investorOwnedPlan.slug}/${suffix}`,
        `/api/vcp/plans/${subtreePlan.slug}/${suffix}`,
        body,
      )
      const allowed = await networkAgent[method](networkPath).send(body)
      expect(allowed.status, `${networkPath} ${JSON.stringify(allowed.body)}`).toBe(ok)
    }
    const approved = await networkAgent
      .post(`/api/vcp/plans/${planSlug}/status`)
      .send({ status: 'approved' })
    expect(approved.status, JSON.stringify(approved.body)).toBe(200)
    const active = await networkAgent
      .post(`/api/vcp/plans/${planSlug}/status`)
      .send({ status: 'active' })
    expect(active.status, JSON.stringify(active.body)).toBe(200)
    await expectPlannerWriteDenied(
      investorAgent,
      stakeholderAgent,
      world,
      'post',
      `/api/vcp/plans/${investorOwnedPlan.slug}/revisions`,
      `/api/vcp/plans/${subtreePlan.slug}/revisions`,
      {},
    )
    const revision = await networkAgent.post(`/api/vcp/plans/${planSlug}/revisions`).send({})
    expect(revision.status, JSON.stringify(revision.body)).toBe(201)
    expect(revision.body.draftRevisionNumber).toEqual(expect.any(Number))
    await expectPlannerWriteDenied(
      investorAgent,
      stakeholderAgent,
      world,
      'delete',
      `/api/vcp/plans/${investorOwnedPlan.slug}`,
      `/api/vcp/plans/${subtreePlan.slug}`,
      {},
    )
    const removedPlan = await networkAgent.delete(`/api/vcp/plans/${planSlug}`)
    expect(removedPlan.status, JSON.stringify(removedPlan.body)).toBe(204)
    expect((await plannerRowCounts(world.networkHome.id))[0]).toBe(0)
    expect((await plannerRowCounts(world.deepGroup.id))[0]).toBe(1)
    expect((await plannerRowCounts(world.stakeholderNetwork.id))[0]).toBe(1)
    const simulation = await investorAgent.post('/api/archimedes/simulate').send({})
    expect(simulation.status).not.toBe(403)
    expect(simulation.body.type ?? '').not.toContain('cross-org-denied')
  })

  it('denies valid investor and stakeholder writes and keeps a legitimate network write', async () => {
    await grantFeature(world.investor.id, 'org-admin.users.manage')
    await grantFeature(world.stakeholderHome.id, 'org-admin.users.manage')
    await grantFeature(world.networkHome.id, 'org-admin.users.manage')
    await grantFeature(world.r1p.org.id, 'financial.dashboard.practice')
    const disposable = await seedUser(AppDataSource, {
      orgId: world.networkHome.id,
      email: `valid-write-${generateSlug()}@${generateSlug()}.test`,
      isAdmin: false,
    })
    const run = new CdrIngestionRun()
    run.orgId = world.networkNear.org.id
    run.importMechanism = 2
    run.sourceRef = 'valid-write'
    run.startedAt = new Date()
    run.status = 'succeeded'
    const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
    const capture = new CdrSourceCapture()
    capture.orgId = world.networkNear.org.id
    capture.firstRunId = savedRun.id
    capture.lastRunId = savedRun.id
    capture.ehrSystem = 1
    capture.ehrRecordKind = 'staff'
    capture.ehrRecordId = generateSlug()
    capture.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
    capture.hashVersion = 1
    capture.rawPayload = {}
    capture.firstSeenAt = new Date()
    capture.lastSeenAt = new Date()
    const savedCapture = await AppDataSource.getRepository(CdrSourceCapture).save(capture)
    const captureId = savedCapture.id
    const inviteDomain = `${generateSlug()}.invite.test`
    await seedAuthDomain(AppDataSource, {
      orgId: world.networkNear.org.id,
      domain: inviteDomain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const ehr = new CdrEhrUser()
    ehr.orgId = world.networkNear.org.id
    ehr.sourceCaptureId = String(captureId)
    ehr.email = `ehr@${inviteDomain}`
    ehr.givenName = 'Valid'
    ehr.familyName = 'Write'
    ehr.isProvider = false
    const savedEhr = await AppDataSource.getRepository(CdrEhrUser).save(ehr)
    const second = new UserOrgMembership()
    second.userId = disposable.id
    second.orgId = world.networkDeep.org.id
    second.isAdmin = false
    second.isProvider = false
    second.nonclinicalScope = 1
    second.deactivatedAt = null
    await AppDataSource.getRepository(UserOrgMembership).save(second)

    const contactBody = { firstName: 'Valid', lastName: 'Write' }
    const documentBody = {
      hostType: 'org',
      hostSlug: world.networkHome.slug,
      documentType: 'contract',
      title: 'Valid contract',
      fileName: 'valid.pdf',
      contentType: 'application/pdf',
      byteSize: 128,
    }
    const locationBody = {
      name: 'Valid clinic',
      type: 'physical',
      ownerPracticeSlug: world.networkDeep.org.slug,
    }
    const profileBody = { legalNames: ['Valid Write LLC'] }
    const before = await snapshotRows([
      world.networkHome.id,
      world.networkDeep.org.id,
      world.networkNear.org.id,
      world.stakeholderNear.org.id,
    ])
    const investorContact = await investorAgent
      .post('/api/contacts')
      .set('X-Org-Context', world.networkHome.slug)
      .send(contactBody)
    expect(investorContact.status, JSON.stringify(investorContact.body)).toBe(403)
    expect(investorContact.body.type).toContain('cross-org-denied')
    const investorDocument = await investorAgent
      .post('/api/documents')
      .set('X-Org-Context', world.networkHome.slug)
      .send(documentBody)
    expect(investorDocument.status, JSON.stringify(investorDocument.body)).toBe(403)
    expect(investorDocument.body.type).toContain('cross-org-denied')
    const investorLocation = await investorAgent
      .post('/api/locations')
      .set('X-Org-Context', world.networkDeep.org.slug)
      .send(locationBody)
    expect(investorLocation.status, JSON.stringify(investorLocation.body)).toBe(403)
    const investorProfile = await investorAgent
      .patch('/api/org-profile')
      .set('X-Org-Context', world.networkHome.slug)
      .send(profileBody)
    expect(investorProfile.status, JSON.stringify(investorProfile.body)).toBe(403)
    expect(investorProfile.body.type).toContain('cross-org-denied')
    const investorUserDelete = await investorAgent
      .delete(`/api/users/${disposable.slug}`)
      .set('X-Org-Context', world.networkHome.slug)
    expect(investorUserDelete.status, JSON.stringify(investorUserDelete.body)).toBe(403)
    const investorInvite = await investorAgent
      .post('/api/users/invite-from-ehr')
      .set('X-Org-Context', world.networkNear.org.slug)
      .send({ ehrUserSlug: savedEhr.slug })
    expect(investorInvite.status, JSON.stringify(investorInvite.body)).toBe(403)
    const investorMembership = await investorAgent
      .delete(`/api/users/${disposable.slug}/memberships/${world.networkDeep.org.slug}`)
      .set('X-Org-Context', world.networkDeep.org.slug)
    expect(investorMembership.status, JSON.stringify(investorMembership.body)).toBe(403)
    const stakeholderContact = await stakeholderAgent
      .post('/api/contacts')
      .set('X-Org-Context', world.stakeholderNear.org.slug)
      .send(contactBody)
    expect(stakeholderContact.status, JSON.stringify(stakeholderContact.body)).toBe(403)
    expect(stakeholderContact.body.type).toContain('cross-org-denied')
    const stakeholderDocument = await stakeholderAgent
      .post('/api/documents')
      .set('X-Org-Context', world.stakeholderNear.org.slug)
      .send({ ...documentBody, hostSlug: world.stakeholderNear.org.slug })
    expect(stakeholderDocument.status, JSON.stringify(stakeholderDocument.body)).toBe(403)
    expect(stakeholderDocument.body.type).toContain('cross-org-denied')
    expect(
      await snapshotRows([
        world.networkHome.id,
        world.networkDeep.org.id,
        world.networkNear.org.id,
        world.stakeholderNear.org.id,
      ]),
    ).toEqual(before)
    const stillActive = await AppDataSource.getRepository(User).findOneByOrFail({
      id: disposable.id,
    })
    expect(stillActive.deactivatedAt).toBeNull()
    const membership = await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
      userId: disposable.id,
      orgId: world.networkDeep.org.id,
    })
    expect(membership.deactivatedAt).toBeNull()

    const networkContact = await networkAgent.post('/api/contacts').send(contactBody)
    expect(networkContact.status, JSON.stringify(networkContact.body)).toBe(201)
    const networkProfile = await networkAgent.patch('/api/org-profile').send(profileBody)
    expect(networkProfile.status, JSON.stringify(networkProfile.body)).toBe(201)
    expect(networkProfile.body.legalNames).toEqual(['Valid Write LLC'])
    const networkLocation = await networkAgent
      .post('/api/locations')
      .set('X-Org-Context', world.networkDeep.org.slug)
      .send(locationBody)
    expect(networkLocation.status, JSON.stringify(networkLocation.body)).toBe(201)
    const networkInvite = await networkAgent
      .post('/api/users/invite-from-ehr')
      .set('X-Org-Context', world.networkNear.org.slug)
      .send({ ehrUserSlug: savedEhr.slug })
    expect(networkInvite.status, JSON.stringify(networkInvite.body)).toBe(201)
    const networkMembership = await networkAgent.delete(
      `/api/users/${disposable.slug}/memberships/${world.networkDeep.org.slug}`,
    )
    expect(networkMembership.status, JSON.stringify(networkMembership.body)).toBe(204)
    const removed = await AppDataSource.getRepository(UserOrgMembership).findOneByOrFail({
      userId: disposable.id,
      orgId: world.networkDeep.org.id,
    })
    expect(removed.deactivatedAt).not.toBeNull()
    const networkUserDelete = await networkAgent.delete(`/api/users/${disposable.slug}`)
    expect(networkUserDelete.status, JSON.stringify(networkUserDelete.body)).toBe(204)
    const gone = await AppDataSource.getRepository(User).findOneByOrFail({ id: disposable.id })
    expect(gone.deactivatedAt).not.toBeNull()
    const networkDocument = await networkAgent.post('/api/documents').send(documentBody)
    expect(networkDocument.status, JSON.stringify(networkDocument.body)).toBe(201)
    const documentSlug = networkDocument.body.document.slug as string
    expect(documentSlug).toEqual(expect.any(String))
    expect(documentSlug.length).toBeGreaterThan(0)
    const patched = await networkAgent
      .patch(`/api/documents/${documentSlug}`)
      .send({ title: 'Valid contract revised' })
    expect(patched.status, JSON.stringify(patched.body)).toBe(200)
    const removedDocument = await networkAgent.delete(`/api/documents/${documentSlug}`)
    expect(removedDocument.status, JSON.stringify(removedDocument.body)).toBe(204)
    const documentLeft = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM document WHERE org_id = ? AND slug = ? AND deactivated_at IS NULL`,
      [world.networkHome.id, documentSlug],
    )) as Array<{ n: number | string }>
    expect(Number(documentLeft[0]?.n ?? 0)).toBe(0)

    const practiceCaller = await seedCallerOn(world.r1p.org.id)
    const practiceAgent = await login(practiceCaller)
    const practicePaths = [
      ['/api/financial/practice/month-to-date', { locationId: world.r2p.location.id }],
      ['/api/financial/practice/forecast', { locationId: world.r2p.location.id }],
      [
        '/api/financial/practice/worklist',
        { kind: 'undelivered-devices', locationId: world.r2p.location.id },
      ],
      ['/api/financial/practice/ledger', { kind: 'invoiced', locationId: world.r2p.location.id }],
      ['/api/financial/practice/opportunity-visits', { locationId: world.r2p.location.id }],
    ] as const
    for (const [path, query] of practicePaths) {
      const invoicesBefore = await AppDataSource.getRepository(CdrInvoice).count({
        where: { orgId: world.r2p.org.id },
      })
      const practiceRoute = await networkAgent.get(path).query(query)
      expect(practiceRoute.status, JSON.stringify(practiceRoute.body)).toBe(403)
      expect(practiceRoute.body.detail).toContain('do not have access to this capability')
      expect(
        await AppDataSource.getRepository(CdrInvoice).count({ where: { orgId: world.r2p.org.id } }),
      ).toBe(invoicesBefore)
      const cross = await practiceAgent.get(path).query(query)
      expect(cross.status, `${path} ${JSON.stringify(cross.body)}`).toBe(404)
      expect(
        await AppDataSource.getRepository(CdrInvoice).count({ where: { orgId: world.r2p.org.id } }),
      ).toBe(invoicesBefore)
    }
  })
})

async function grantFeature(orgId: number, featureKey: FeatureKey): Promise<void> {
  const repo = AppDataSource.getRepository(OrgFeatureGrant)
  const existing = await repo.findOne({ where: { orgId, roleKey: 'org_admin', featureKey } })
  if (existing != null) {
    existing.enabled = true
    await repo.save(existing)
    return
  }
  const row = new OrgFeatureGrant()
  row.orgId = orgId
  row.roleKey = 'org_admin'
  row.featureKey = featureKey
  row.enabled = true
  await repo.save(row)
}

async function seedCallerOn(orgId: number): Promise<Caller> {
  const domain = `${generateSlug()}.practice-home.test`
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const email = `practice@${domain}`
  await seedUser(AppDataSource, { orgId, email, isAdmin: true })
  const backfillRunner = AppDataSource.createQueryRunner()
  try {
    await backfillFinancialPersonAssignments(backfillRunner)
  } finally {
    await backfillRunner.release()
  }
  return { email }
}

async function expectPlannerWriteDenied(
  investorAgent: ReturnType<typeof request.agent>,
  stakeholderAgent: ReturnType<typeof request.agent>,
  world: World,
  method: 'post' | 'delete',
  networkPath: string,
  subtreePath: string,
  body: Record<string, unknown>,
): Promise<void> {
  const networkBefore = await plannerRowCounts(world.networkHome.id)
  const investorBefore = await plannerRowCounts(world.deepGroup.id)
  const subtreeBefore = await plannerRowCounts(world.stakeholderNetwork.id)
  const denied = await investorAgent[method](networkPath)
    .set('X-Org-Context', world.deepGroup.slug)
    .send(body)
  expect(denied.status, networkPath).toBe(403)
  expect(denied.body.type, networkPath).toContain('cross-org-denied')
  expect(denied.body.detail, networkPath).toContain('Full access to the target practice')
  const subtree = await stakeholderAgent[method](subtreePath)
    .set('X-Org-Context', world.stakeholderNetwork.slug)
    .send(body)
  expect(subtree.status, subtreePath).toBe(403)
  expect(subtree.body.type, subtreePath).toContain('cross-org-denied')
  expect(subtree.body.detail, subtreePath).toContain('Full access to the target practice')
  expect(await plannerRowCounts(world.networkHome.id)).toEqual(networkBefore)
  expect(await plannerRowCounts(world.deepGroup.id)).toEqual(investorBefore)
  expect(await plannerRowCounts(world.stakeholderNetwork.id)).toEqual(subtreeBefore)
}

async function plannerRowCounts(orgId: number): Promise<number[]> {
  const tables = ['vcp_plan', 'vcp_plan_group', 'vcp_plan_unit', 'vcp_plan_revision'] as const
  const counts: number[] = []
  for (const table of tables) {
    const rows = (await AppDataSource.query(
      table === 'vcp_plan'
        ? `SELECT COUNT(*) AS n FROM vcp_plan WHERE org_id = ? AND deactivated_at IS NULL`
        : `SELECT COUNT(*) AS n FROM \`${table}\` child
           INNER JOIN vcp_plan plan ON plan.id = child.plan_id
           WHERE plan.org_id = ? AND child.deactivated_at IS NULL AND plan.deactivated_at IS NULL`,
      [orgId],
    )) as Array<{ n: number | string }>
    counts.push(Number(rows[0]?.n ?? 0))
  }
  return counts
}

async function snapshotRows(ids: number[]): Promise<number[]> {
  const tables = ['contact', 'document', 'location', 'user', 'org_operational_profile']
  const counts: number[] = []
  for (const table of tables) {
    const rows = (await AppDataSource.query(
      `SELECT COUNT(*) AS n FROM \`${table}\` WHERE org_id IN (?)`,
      [ids],
    )) as Array<{ n: number | string }>
    counts.push(Number(rows[0]?.n ?? 0))
  }
  const memberships = (await AppDataSource.query(
    `SELECT COUNT(*) AS n FROM user_org_membership WHERE org_id IN (?) AND deactivated_at IS NULL`,
    [ids],
  )) as Array<{ n: number | string }>
  counts.push(Number(memberships[0]?.n ?? 0))
  return counts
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
      principal: testPrincipal({ userId: 1, orgId: focusOrgId }),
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
      principal: testPrincipal({ userId: 1, orgId: focusOrgId }),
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
