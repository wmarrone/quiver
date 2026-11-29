import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROBLEM_TYPES } from '../../../middleware/problemJson'
import { Location } from '../../../entities/Location'
import { Org } from '../../../entities/Org'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import * as assignedPracticesModule from '../../featureAccess/resolveAssignedPractices'
import { resolveFinancialDashboardScope } from '../financialDashboardScope'

function makeRes(): {
  res: Response
  bag: { status?: number; body?: { type?: string; detail?: string } }
} {
  const bag: { status?: number; body?: { type?: string; detail?: string } } = {}
  const res = {
    status(code: number) {
      bag.status = code
      return this
    },
    type() {
      return this
    },
    json(body: { type?: string; detail?: string }) {
      bag.body = body
      return this
    },
  } as unknown as Response
  return { res, bag }
}

function makeReq(query: Record<string, string>): Request {
  return { query } as unknown as Request
}

function makeDs(opts: {
  practice?: { id: number; slug: string } | null
  practiceLocations?: Array<{ id: number }>
}): DataSource {
  return {
    getRepository: (entity: unknown) => {
      if (entity === Org) {
        return { findOne: async () => opts.practice ?? null }
      }
      if (entity === Location) {
        return {
          find: async () => opts.practiceLocations ?? [],
          findOne: async () => null,
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

describe('resolveFinancialDashboardScope practiceSlug', () => {
  const rollup = {
    resolvePracticeOrgs: vi.fn(async () => ({ orgIds: [20, 30], orgSlugs: ['arrow', 'lakeside'] })),
  }
  const defaultPrincipal = testPrincipal({ userId: 1, orgId: 1, effectiveOrgId: 1 })

  beforeEach(() => {
    vi.restoreAllMocks()
    rollup.resolvePracticeOrgs.mockClear()
  })

  it('400s when practiceSlug is combined with another scope key', async () => {
    const { res, bag } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ practiceSlug: 'arrow', tagSlug: 'ohio' }),
      res,
      dataSource: makeDs({}),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal: defaultPrincipal,
    })
    expect(result.ok).toBe(false)
    expect(bag.status).toBe(400)
    expect(bag.body?.type).toBe(PROBLEM_TYPES.badRequest)
    expect(bag.body?.detail).toMatch(/practiceSlug/)
    expect(rollup.resolvePracticeOrgs).not.toHaveBeenCalled()
  })

  it('404s when the slug is not in the hat rollup', async () => {
    const { res, bag } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ practiceSlug: 'foreign' }),
      res,
      dataSource: makeDs({ practice: null }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal: defaultPrincipal,
    })
    expect(result.ok).toBe(false)
    expect(bag.status).toBe(404)
    expect(bag.body?.type).toBe(PROBLEM_TYPES.notFound)
    expect(bag.body?.detail).toMatch(/practiceSlug/)
  })

  it('returns the practice as focusOrgId with undefined locationIds when unrestricted', async () => {
    const { res } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ practiceSlug: 'arrow' }),
      res,
      dataSource: makeDs({ practice: { id: 20, slug: 'arrow' } }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal: defaultPrincipal,
    })
    expect(result).toEqual({ ok: true, locationIds: undefined, focusOrgId: 20 })
  })

  it('intersects unit grants with that practice’s locations and ignores sibling clinics', async () => {
    const { res } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ practiceSlug: 'arrow' }),
      res,
      dataSource: makeDs({
        practice: { id: 20, slug: 'arrow' },
        practiceLocations: [{ id: 11 }, { id: 12 }],
      }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [3],
        operatingUnitSlugs: ['north'],
        locationIds: [11, 99],
      },
      principal: defaultPrincipal,
    })
    expect(result).toEqual({ ok: true, locationIds: [11], focusOrgId: 20 })
  })

  it('404s when the unit grant has no locations in the selected practice', async () => {
    const { res, bag } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ practiceSlug: 'arrow' }),
      res,
      dataSource: makeDs({
        practice: { id: 20, slug: 'arrow' },
        practiceLocations: [{ id: 11 }],
      }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [8],
        operatingUnitSlugs: ['other'],
        locationIds: [99],
      },
      principal: defaultPrincipal,
    })
    expect(result.ok).toBe(false)
    expect(bag.status).toBe(404)
  })

  it('does not treat a client orgId query as scope', async () => {
    const { res } = makeRes()
    const principal = testPrincipal({ userId: 1, orgId: 1, effectiveOrgId: 1 })
    expect(principal.effectiveOrgId).toBe(1)
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ orgId: '99' }),
      res,
      dataSource: makeDs({}),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal,
    })
    expect(result).toEqual({ ok: true, locationIds: undefined, focusOrgId: undefined })
    expect(rollup.resolvePracticeOrgs).not.toHaveBeenCalled()
  })

  it('404s a locationId that is outside the viewer rollup', async () => {
    const { res, bag } = makeRes()
    const viewer = {
      resolvePracticeOrgs: vi.fn(async () => ({ orgIds: [20], orgSlugs: ['arrow'] })),
    }
    const result = await resolveFinancialDashboardScope({
      req: makeReq({ locationId: '44' }),
      res,
      dataSource: makeDs({}),
      rollupService: viewer as never,
      effectiveOrgId: 2,
      homeOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal: testPrincipal({ userId: 1, orgId: 1, effectiveOrgId: 2 }),
    })
    expect(result.ok).toBe(false)
    expect(bag.status).toBe(404)
    expect(bag.body?.type).toBe(PROBLEM_TYPES.notFound)
    expect(bag.body?.detail).toMatch(/locationId/)
    expect(viewer.resolvePracticeOrgs).toHaveBeenCalledWith(2, 1)
  })

  it('filters whole-org default scope by per-person assigned practices when financial.dashboard.portfolio is scoped', async () => {
    vi.spyOn(assignedPracticesModule, 'resolveAssignedPractices').mockResolvedValueOnce({
      kind: 'practices',
      practiceOrgIds: [20],
    })
    vi.spyOn(assignedPracticesModule, 'resolveAssignedPractices').mockResolvedValueOnce({
      kind: 'practices',
      practiceOrgIds: [20],
    })
    const { res } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({}),
      res,
      dataSource: makeDs({ practiceLocations: [{ id: 101 }, { id: 102 }] }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal: defaultPrincipal,
    })
    expect(result).toEqual({ ok: true, locationIds: [101, 102], focusOrgId: undefined })
  })

  it('returns empty locationIds on whole-org default scope when per-person assignment is none', async () => {
    vi.spyOn(assignedPracticesModule, 'resolveAssignedPractices').mockResolvedValueOnce({
      kind: 'none',
    })
    const { res } = makeRes()
    const result = await resolveFinancialDashboardScope({
      req: makeReq({}),
      res,
      dataSource: makeDs({ practiceLocations: [{ id: 101 }] }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
      principal: defaultPrincipal,
    })
    expect(result).toEqual({ ok: true, locationIds: [], focusOrgId: undefined })
  })

  it('does not throw when a caller omits principal', async () => {
    const { res: resPractice } = makeRes()
    const practiceResult = await resolveFinancialDashboardScope({
      req: makeReq({ practiceSlug: 'arrow' }),
      res: resPractice,
      dataSource: makeDs({ practice: { id: 20, slug: 'arrow' } }),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
    })
    expect(practiceResult).toEqual({ ok: true, locationIds: undefined, focusOrgId: 20 })

    const { res: resWhole } = makeRes()
    const wholeResult = await resolveFinancialDashboardScope({
      req: makeReq({}),
      res: resWhole,
      dataSource: makeDs({}),
      rollupService: rollup as never,
      effectiveOrgId: 1,
      nonclinicalScope: { kind: 'unrestricted' },
    })
    expect(wholeResult).toEqual({ ok: true, locationIds: undefined, focusOrgId: undefined })
  })
})
