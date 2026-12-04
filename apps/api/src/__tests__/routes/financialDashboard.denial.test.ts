import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { createFinancialDashboardController } from '../../controllers/financialDashboardController'
import { FINANCIAL_DASHBOARD_AUDIT_ACTIONS } from '../../audit/financialDashboardAuditActions'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import { requireFeature } from '../../services/authz/featureGuards'
import { requirePhiAccess } from '../../services/authz/withinOrg'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import type { FinancialMonthToDateService } from '../../services/financial/financialMonthToDateService'
import type { PlatformSettingsService } from '../../services/platformSettings/PlatformSettingsService'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const getMonthToDate = vi.fn()
const getForecast = vi.fn()
const getWorklist = vi.fn()
const getLedger = vi.fn()
const getOpportunityVisits = vi.fn()
const resolvePracticeOrgs = vi.fn()
const authorizedFinancialTree = vi.fn()

function portfolioAssignmentDataSource(
  orgFindOne: () => Promise<unknown>,
): DataSource {
  return {
    getRepository: (entity: unknown) => {
      if (entity === Org) return { findOne: orgFindOne, find: async () => [] }
      if (entity === UserFeatureAssignment) {
        return {
          find: async () => [
            {
              id: 1,
              featureKey: 'financial.dashboard.portfolio',
              allPractices: true,
              revokedAt: null,
            },
          ],
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

function grant(keys: string[]) {
  const decisions: Record<string, { granted: boolean; visible: boolean }> = {}
  for (const key of keys) {
    decisions[key] = { granted: true, visible: true }
  }
  mockResolve.mockResolvedValue({ features: keys, decisions })
}

function mount(principal: Principal | undefined, dataSource: DataSource = {} as DataSource) {
  const app = express()
  app.use((req, _res, next) => {
    if (principal != null) {
      ;(req as express.Request).principal = principal
      ;(req as express.Request).audit = {
        log: async (e: unknown) => {
          auditLog.push(e)
        },
      } as never
    }
    next()
  })
  const ds = dataSource
  const c = createFinancialDashboardController(
    ds,
    {
      getEffective: vi.fn().mockResolvedValue({ suno: { appBaseUrl: 'https://app.suno.tech' } }),
    } as unknown as PlatformSettingsService,
    {
      service: {
        getMonthToDate,
        getForecast,
        getWorklist,
        getLedger,
        getOpportunityVisits,
      } as unknown as FinancialMonthToDateService,
      rollupService: { resolvePracticeOrgs, authorizedFinancialTree } as never,
    },
  )
  const practice = requireFeature(ds, 'financial.dashboard.practice')
  const portfolio = requireFeature(ds, 'financial.dashboard.portfolio')
  const phi = requirePhiAccess()
  app.get(
    '/api/financial/practice/month-to-date',
    (req, _res, next) => {
      req.params.view = 'practice'
      next()
    },
    practice,
    c.getMonthToDate,
  )
  app.get(
    '/api/financial/practice/forecast',
    (req, _res, next) => {
      req.params.view = 'practice'
      next()
    },
    practice,
    c.getForecast,
  )
  app.get(
    '/api/financial/portfolio/month-to-date',
    (req, _res, next) => {
      req.params.view = 'portfolio'
      next()
    },
    portfolio,
    c.getMonthToDate,
  )
  app.get(
    '/api/financial/portfolio/forecast',
    (req, _res, next) => {
      req.params.view = 'portfolio'
      next()
    },
    portfolio,
    c.getForecast,
  )
  app.get(
    '/api/financial/practice/worklist',
    (req, _res, next) => {
      req.params.view = 'practice'
      next()
    },
    practice,
    phi,
    c.getWorklist,
  )
  app.get(
    '/api/financial/portfolio/worklist',
    (req, _res, next) => {
      req.params.view = 'portfolio'
      next()
    },
    portfolio,
    c.getWorklist,
  )
  app.get(
    '/api/financial/practice/ledger',
    (req, _res, next) => {
      req.params.view = 'practice'
      next()
    },
    practice,
    phi,
    c.getLedger,
  )
  app.get(
    '/api/financial/portfolio/ledger',
    (req, _res, next) => {
      req.params.view = 'portfolio'
      next()
    },
    portfolio,
    c.getLedger,
  )
  app.get(
    '/api/financial/practice/opportunity-visits',
    (req, _res, next) => {
      req.params.view = 'practice'
      next()
    },
    practice,
    phi,
    c.getOpportunityVisits,
  )
  app.get(
    '/api/financial/portfolio/opportunity-visits',
    (req, _res, next) => {
      req.params.view = 'portfolio'
      next()
    },
    portfolio,
    c.getOpportunityVisits,
  )
  return app
}

let auditLog: unknown[] = []

describe('financial dashboard routes', () => {
  beforeEach(() => {
    mockResolve.mockReset()
    getMonthToDate.mockReset().mockResolvedValue({ view: 'practice', locations: [], totals: {} })
    getForecast.mockReset().mockResolvedValue({
      view: 'practice',
      opportunityVisits: [],
      billingQueue: [],
      upcomingInvoiced: [],
    })
    getWorklist.mockReset().mockResolvedValue({ items: [], page: 1, pageSize: 25, total: 0 })
    getLedger.mockReset().mockResolvedValue({ items: [], page: 1, pageSize: 25, total: 0 })
    getOpportunityVisits
      .mockReset()
      .mockResolvedValue({ items: [], page: 1, pageSize: 25, total: 0 })
    resolvePracticeOrgs.mockReset().mockResolvedValue({ orgIds: [1], orgSlugs: ['a'] })
    authorizedFinancialTree.mockReset().mockResolvedValue({
      orgIds: [1],
      orgSlugs: ['a'],
      switchTargetIds: [1],
      parentByPracticeId: new Map(),
      nodesByOrgId: new Map([
        [
          1,
          {
            orgId: 1,
            canAccessPhi: true,
            stakeholderOnly: false,
            accessLevel: 'full',
            practiceGroupParentId: null,
          },
        ],
      ]),
    })
    auditLog = []
  })

  it('denies practice month-to-date without financial.dashboard.practice', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }))
    const res = await request(app).get('/api/financial/practice/month-to-date')
    expect(res.status).toBe(403)
    expect(getMonthToDate).not.toHaveBeenCalled()
  })

  it('denies portfolio month-to-date without financial.dashboard.portfolio', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }))
    const res = await request(app).get('/api/financial/portfolio/month-to-date')
    expect(res.status).toBe(403)
    expect(getMonthToDate).not.toHaveBeenCalled()
  })

  it('denies practice forecast without financial.dashboard.practice', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }))
    const res = await request(app).get('/api/financial/practice/forecast')
    expect(res.status).toBe(403)
    expect(getForecast).not.toHaveBeenCalled()
  })

  it('denies portfolio forecast without financial.dashboard.portfolio', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }))
    const res = await request(app).get('/api/financial/portfolio/forecast')
    expect(res.status).toBe(403)
    expect(getForecast).not.toHaveBeenCalled()
  })

  it('does not take orgId from the query string; money is scoped to effectiveOrgId', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        orgSlug: 'home',
        effectiveOrgId: 10,
        effectiveOrgSlug: 'home',
      }),
    )
    const res = await request(app).get('/api/financial/practice/month-to-date?orgId=99')
    expect(res.status).toBe(200)
    expect(getMonthToDate).toHaveBeenCalledWith(10, 'practice', {
      locationIds: undefined,
      homeOrgId: 10,
    })
    expect(getMonthToDate).not.toHaveBeenCalledWith(99, expect.anything(), expect.anything())
  })

  it('403s when nonclinical scope is none even with the feature key', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: { kind: 'none' },
      }),
    )
    const res = await request(app).get('/api/financial/practice/month-to-date')
    expect(res.status).toBe(403)
    expect(getMonthToDate).not.toHaveBeenCalled()
  })

  it('unit-scoped callers receive only granted location ids', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [3],
          operatingUnitSlugs: ['riverton'],
          locationIds: [11, 12],
        },
      }),
    )
    const res = await request(app).get('/api/financial/practice/month-to-date')
    expect(res.status).toBe(200)
    expect(getMonthToDate).toHaveBeenCalledWith(10, 'practice', {
      locationIds: [11, 12],
      homeOrgId: 10,
    })
  })

  it('returns 404 when the requested location is not in the practice rollup', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }), {
      getRepository: () => ({
        findOne: async () => null,
        find: async () => [],
      }),
    } as unknown as DataSource)
    const res = await request(app).get('/api/financial/practice/month-to-date?locationId=99')
    expect(res.status).toBe(404)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.notFound)
    expect(getMonthToDate).not.toHaveBeenCalled()
  })

  it('403s worklist when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/worklist?kind=undelivered-devices')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getWorklist).not.toHaveBeenCalled()
  })

  it('audits worklist reads without PHI in details', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/worklist?kind=undelivered-devices')
    expect(res.status).toBe(200)
    expect(getWorklist).toHaveBeenCalled()
    expect(auditLog[0]).toEqual(
      expect.objectContaining({
        action: FINANCIAL_DASHBOARD_AUDIT_ACTIONS.worklistRead,
        resourceType: 'financial_dashboard_worklist',
        resourceId: 10,
        details: expect.objectContaining({
          view: 'practice',
          kind: 'undelivered-devices',
        }),
      }),
    )
    const details = (auditLog[0] as { details: Record<string, unknown> }).details
    expect(JSON.stringify(details)).not.toMatch(/patient/i)
  })

  it('denies practice ledger without financial.dashboard.practice', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=invoiced')
    expect(res.status).toBe(403)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('403s the delivered ledger when canAccessPhi is false', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=delivered')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('403s ledger when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=invoiced')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('unit-scoped ledger callers receive only granted location ids', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: true,
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [3],
          operatingUnitSlugs: ['riverton'],
          locationIds: [11, 12],
        },
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=delivered')
    expect(res.status).toBe(200)
    expect(getLedger).toHaveBeenCalledWith(
      10,
      'practice',
      'https://app.suno.tech',
      expect.objectContaining({ kind: 'delivered', page: 1, pageSize: 25 }),
      { locationIds: [11, 12], homeOrgId: 10 },
    )
  })

  it('accepts limit=all on the ledger without a silent cap', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=invoiced&limit=all')
    expect(res.status).toBe(200)
    expect(getLedger).toHaveBeenCalledWith(
      10,
      'practice',
      'https://app.suno.tech',
      expect.objectContaining({ kind: 'invoiced', page: 1, pageSize: 0, all: true }),
      { locationIds: undefined, homeOrgId: 10 },
    )
    expect(auditLog[0]).toEqual(
      expect.objectContaining({
        details: expect.objectContaining({
          view: 'practice',
          kind: 'invoiced',
          page: 1,
          pageSize: 'all',
        }),
      }),
    )
  })

  it('rejects limit=all on opportunity-visits', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/opportunity-visits?limit=all')
    expect(res.status).toBe(400)
    expect(getOpportunityVisits).not.toHaveBeenCalled()
  })

  it('audits ledger reads without PHI in details', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=collected')
    expect(res.status).toBe(200)
    expect(getLedger).toHaveBeenCalled()
    expect(auditLog[0]).toEqual(
      expect.objectContaining({
        action: FINANCIAL_DASHBOARD_AUDIT_ACTIONS.ledgerRead,
        resourceType: 'financial_dashboard_ledger',
        resourceId: 10,
        details: expect.objectContaining({
          view: 'practice',
          kind: 'collected',
          page: 1,
          pageSize: 25,
        }),
      }),
    )
    const details = (auditLog[0] as { details: Record<string, unknown> }).details
    expect(JSON.stringify(details)).not.toMatch(/patient/i)
    expect(JSON.stringify(details)).not.toMatch(/amount/i)
  })

  it('403s draft-payments ledger when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=draft-payments')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('denies draft-payments ledger without financial.dashboard.practice', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=draft-payments')
    expect(res.status).toBe(403)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('403s refunds ledger when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=refunds')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('denies refunds ledger without financial.dashboard.practice', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=refunds')
    expect(res.status).toBe(403)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('403s upcoming-invoiced ledger when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=upcoming-invoiced')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('denies upcoming-invoiced ledger without financial.dashboard.practice', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=upcoming-invoiced')
    expect(res.status).toBe(403)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('403s billing-queue ledger when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/ledger?kind=billing-queue')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getLedger).not.toHaveBeenCalled()
  })

  it('403s opportunity-visits when canAccessPhi is false and does not return patient rows', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/financial/practice/opportunity-visits')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getOpportunityVisits).not.toHaveBeenCalled()
  })

  it('audits opportunity-visits reads without PHI in details', async () => {
    grant(['financial.dashboard.practice'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10, canAccessPhi: true }),
    )
    const res = await request(app).get('/api/financial/practice/opportunity-visits')
    expect(res.status).toBe(200)
    expect(getOpportunityVisits).toHaveBeenCalled()
    expect(auditLog[0]).toEqual(
      expect.objectContaining({
        action: FINANCIAL_DASHBOARD_AUDIT_ACTIONS.opportunityVisitsRead,
        resourceType: 'financial_dashboard_opportunity_visits',
        resourceId: 10,
        details: expect.objectContaining({
          view: 'practice',
          page: 1,
          pageSize: 25,
        }),
      }),
    )
    const details = (auditLog[0] as { details: Record<string, unknown> }).details
    expect(JSON.stringify(details)).not.toMatch(/patient/i)
    expect(JSON.stringify(details)).not.toMatch(/amount/i)
  })

  it('loads portfolio month-to-date as the in-graph practice org when practiceSlug is set', async () => {
    grant(['financial.dashboard.portfolio'])
    resolvePracticeOrgs.mockResolvedValue({ orgIds: [20], orgSlugs: ['arrow'] })
    const ds = portfolioAssignmentDataSource(async () => ({ id: 20, slug: 'arrow' }))
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 1,
        orgSlug: 'network',
        orgType: 1,
        effectiveOrgId: 1,
        effectiveOrgSlug: 'network',
      }),
      ds,
    )
    const res = await request(app).get('/api/financial/portfolio/month-to-date?practiceSlug=arrow')
    expect(res.status).toBe(200)
    expect(getMonthToDate).toHaveBeenCalledWith(20, 'portfolio', {
      locationIds: undefined,
      homeOrgId: 1,
    })
  })

  it('404s portfolio month-to-date when practiceSlug is outside the hat rollup', async () => {
    grant(['financial.dashboard.portfolio'])
    resolvePracticeOrgs.mockResolvedValue({ orgIds: [20], orgSlugs: ['arrow'] })
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return { findOne: async () => null }
        }
        if (entity === Location) {
          return { find: async () => [] }
        }
        return { findOne: async () => null, find: async () => [] }
      },
    } as unknown as DataSource
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 1,
        orgSlug: 'network',
        orgType: 1,
        effectiveOrgId: 1,
      }),
      ds,
    )
    const res = await request(app).get(
      '/api/financial/portfolio/month-to-date?practiceSlug=foreign',
    )
    expect(res.status).toBe(404)
    expect(getMonthToDate).not.toHaveBeenCalled()
  })

  it('includes practiceSlug in ledger audit details without PHI', async () => {
    grant(['financial.dashboard.portfolio'])
    resolvePracticeOrgs.mockResolvedValue({ orgIds: [20], orgSlugs: ['arrow'] })
    const ds = portfolioAssignmentDataSource(async () => ({ id: 20, slug: 'arrow' }))
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 1,
        orgSlug: 'network',
        orgType: 1,
        effectiveOrgId: 1,
        canAccessPhi: true,
      }),
      ds,
    )
    const res = await request(app).get(
      '/api/financial/portfolio/ledger?kind=invoiced&practiceSlug=arrow',
    )
    expect(res.status).toBe(200)
    expect(getLedger).toHaveBeenCalledWith(
      20,
      'portfolio',
      'https://app.suno.tech',
      expect.objectContaining({ kind: 'invoiced' }),
      { locationIds: undefined, homeOrgId: 1 },
    )
    expect(auditLog[0]).toEqual(
      expect.objectContaining({
        resourceId: 1,
        details: expect.objectContaining({
          view: 'portfolio',
          practiceSlug: 'arrow',
        }),
      }),
    )
    const details = (auditLog[0] as { details: Record<string, unknown> }).details
    expect(JSON.stringify(details)).not.toMatch(/patient/i)
    expect(JSON.stringify(details)).not.toMatch(/amount/i)
  })

  it('audits PHI_ACCESS_DENIED on a portfolio patient route when the path is not stakeholder', async () => {
    grant(['financial.dashboard.portfolio'])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 1, effectiveOrgId: 1, canAccessPhi: false }),
    )
    const res = await request(app).get('/api/financial/portfolio/worklist?kind=undelivered-devices')
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getWorklist).not.toHaveBeenCalled()
    expect(auditLog).toEqual([expect.objectContaining({ action: 'PHI_ACCESS_DENIED' })])
  })

  it('does not audit a stakeholder-reached portfolio patient route', async () => {
    grant(['financial.dashboard.portfolio'])
    authorizedFinancialTree.mockResolvedValue({
      orgIds: [20],
      orgSlugs: ['held'],
      switchTargetIds: [1, 20],
      parentByPracticeId: new Map(),
      nodesByOrgId: new Map([
        [
          20,
          {
            orgId: 20,
            canAccessPhi: false,
            stakeholderOnly: true,
            accessLevel: 'read',
            practiceGroupParentId: null,
          },
        ],
      ]),
    })
    resolvePracticeOrgs.mockResolvedValue({ orgIds: [20], orgSlugs: ['held'] })
    const ds = {
      getRepository: (entity: unknown) => {
        if (entity === Org) return { findOne: async () => ({ id: 20, slug: 'held' }) }
        return { findOne: async () => null, find: async () => [] }
      },
    } as unknown as DataSource
    const app = mount(
      testPrincipal({ userId: 1, orgId: 1, effectiveOrgId: 1, canAccessPhi: false }),
      ds,
    )
    const res = await request(app).get(
      '/api/financial/portfolio/worklist?kind=undelivered-devices&practiceSlug=held',
    )
    expect(res.status).toBe(403)
    expect((res.body as { type?: string }).type).toBe(PROBLEM_TYPES.phiRestrictedContext)
    expect(getWorklist).not.toHaveBeenCalled()
    expect(auditLog).toEqual([])
  })
})
