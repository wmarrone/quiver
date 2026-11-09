import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyVcpPlannerFacts } from '@quiver/types'
import { testPrincipal } from '../../__tests__/testPrincipal'

const getActuals = vi.fn()
const resolvePracticeOrgs = vi.fn()
const expandOperatingUnitToLocationIds = vi.fn()

vi.mock('../../services/vcp/vcpPlannerActualsService', () => ({
  createVcpPlannerActualsService: () => ({ getActuals }),
  VcpPlannerLocationNotInScopeError: class VcpPlannerLocationNotInScopeError extends Error {},
}))

vi.mock('../../services/vcp/vcpOrgRollupService', () => ({
  VcpOrgRollupService: class {
    resolvePracticeOrgs = resolvePracticeOrgs
  },
}))

vi.mock('../../services/operational/expandOperatingUnit', () => ({
  expandOperatingUnitToLocationIds: (...args: unknown[]) =>
    expandOperatingUnitToLocationIds(...args),
}))

import { createVcpPlannerController } from '../vcpPlannerController'

function makeRes(): { res: Response; bag: { body?: unknown; status?: number; type?: string } } {
  const bag: { body?: unknown; status?: number; type?: string } = {}
  const res = {
    status(c: number) {
      bag.status = c
      return this
    },
    type(t: string) {
      bag.type = t
      return this
    },
    json(b: unknown) {
      bag.body = b
      return this
    },
  } as unknown as Response
  return { res, bag }
}

function makeReq(
  principal: ReturnType<typeof testPrincipal>,
  query: Record<string, string> = {},
): Request {
  return {
    principal,
    query,
  } as unknown as Request
}

function stubActuals() {
  return {
    horizon: 'T3' as const,
    computedAt: '2026-06-04T00:00:00.000Z',
    periodStart: '2026-03-01',
    periodEnd: '2026-05-31',
    practiceOrgCount: 1,
    practiceOrgSlugs: ['practice-a'],
    revenueCents: 0,
    facts: emptyVcpPlannerFacts(),
  }
}

function chainQb(raw: unknown[]) {
  const qb: Record<string, unknown> = {}
  const self = () => qb
  for (const method of ['innerJoin', 'where', 'andWhere', 'select']) {
    qb[method] = vi.fn(self)
  }
  qb.getRawMany = vi.fn(async () => raw)
  return qb
}

describe('vcpPlannerController scope params', () => {
  const principal = testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 })
  let ouFindOne: ReturnType<typeof vi.fn>
  let orgFindOne: ReturnType<typeof vi.fn>
  let locationFind: ReturnType<typeof vi.fn>
  let tagFindOne: ReturnType<typeof vi.fn>
  let assignmentQb: ReturnType<typeof chainQb>
  let dataSource: DataSource
  let controller: ReturnType<typeof createVcpPlannerController>

  beforeEach(() => {
    vi.clearAllMocks()
    getActuals.mockResolvedValue(stubActuals())
    resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10],
      orgSlugs: ['practice-a'],
    })
    expandOperatingUnitToLocationIds.mockResolvedValue([101, 102])
    ouFindOne = vi.fn()
    orgFindOne = vi.fn().mockResolvedValue({ id: 10, isPracticeGroup: false })
    locationFind = vi.fn()
    tagFindOne = vi.fn()
    assignmentQb = chainQb([{ id: 101 }, { id: 102 }])

    dataSource = {
      getRepository: (entity: { name?: string }) => {
        switch (entity.name) {
          case 'OperatingUnit':
            return { findOne: ouFindOne }
          case 'Org':
            return { findOne: orgFindOne }
          case 'Location':
            return { find: locationFind }
          case 'LocationTag':
            return { findOne: tagFindOne }
          case 'LocationTagAssignment':
            return { createQueryBuilder: () => assignmentQb }
          default:
            throw new Error(`Unexpected entity ${entity.name}`)
        }
      },
    } as unknown as DataSource

    controller = createVcpPlannerController(dataSource)
  })

  it('resolves operatingUnitSlug to a location id set', async () => {
    ouFindOne.mockResolvedValue({ id: 7, slug: 'midwest', orgId: 10, deactivatedAt: null })
    locationFind.mockResolvedValue([
      { id: 101, orgId: 10 },
      { id: 102, orgId: 10 },
    ])
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', operatingUnitSlug: 'midwest' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBeUndefined()
    expect(getActuals).toHaveBeenCalledWith(10, 'T3', {
      locationIds: [101, 102],
      scopeKind: 'operating_unit',
      scopeSlug: 'midwest',
      homeOrgId: 10,
      operatorGrant: false,
    })
  })

  it('resolves tagSlug to a location id set', async () => {
    tagFindOne.mockResolvedValue({ id: 3, slug: 'ohio', orgId: 10, deactivatedAt: null })
    const { res } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', tagSlug: 'ohio' }),
      res,
      vi.fn(),
    )

    expect(getActuals).toHaveBeenCalledWith(10, 'T3', {
      locationIds: [101, 102],
      scopeKind: 'tag',
      scopeSlug: 'ohio',
      homeOrgId: 10,
      operatorGrant: false,
    })
  })

  it('rejects combining locationId with operatingUnitSlug', async () => {
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', locationId: '5', operatingUnitSlug: 'midwest' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBe(400)
    expect(bag.body).toMatchObject({
      title: 'Invalid scope',
      detail: 'Specify at most one of locationId, operatingUnitSlug, or tagSlug',
    })
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('rejects combining operatingUnitSlug with tagSlug', async () => {
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', operatingUnitSlug: 'midwest', tagSlug: 'ohio' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBe(400)
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('returns 404 when operatingUnitSlug is out of scope', async () => {
    ouFindOne.mockResolvedValue(null)
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', operatingUnitSlug: 'missing' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBe(404)
    expect(bag.body).toMatchObject({
      title: 'Operating unit not found',
      detail: 'operatingUnitSlug is not part of this practice rollup',
    })
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('returns 404 when operatingUnitSlug resolves to zero locations', async () => {
    ouFindOne.mockResolvedValue({ id: 7, slug: 'empty', orgId: 10, deactivatedAt: null })
    expandOperatingUnitToLocationIds.mockResolvedValue([])
    locationFind.mockResolvedValue([])
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', operatingUnitSlug: 'empty' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBe(404)
    expect(bag.body).toMatchObject({
      title: 'Operating unit has no locations',
      detail: 'operatingUnitSlug resolves to zero locations',
    })
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('returns 404 when tagSlug is out of scope', async () => {
    tagFindOne.mockResolvedValue(null)
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', tagSlug: 'missing' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBe(404)
    expect(bag.body).toMatchObject({
      title: 'Location tag not found',
      detail: 'tagSlug is not part of this practice rollup',
    })
  })

  it('returns 404 when tagSlug resolves to zero locations', async () => {
    tagFindOne.mockResolvedValue({ id: 3, slug: 'empty-tag', orgId: 10, deactivatedAt: null })
    assignmentQb = chainQb([])
    dataSource = {
      getRepository: (entity: { name?: string }) => {
        switch (entity.name) {
          case 'OperatingUnit':
            return { findOne: ouFindOne }
          case 'Org':
            return { findOne: orgFindOne }
          case 'Location':
            return { find: locationFind }
          case 'LocationTag':
            return { findOne: tagFindOne }
          case 'LocationTagAssignment':
            return { createQueryBuilder: () => assignmentQb }
          default:
            throw new Error(`Unexpected entity ${entity.name}`)
        }
      },
    } as unknown as DataSource
    controller = createVcpPlannerController(dataSource)
    const { res, bag } = makeRes()

    await controller.getActuals(
      makeReq(principal, { horizon: 'T3', tagSlug: 'empty-tag' }),
      res,
      vi.fn(),
    )

    expect(bag.status).toBe(404)
    expect(bag.body).toMatchObject({
      title: 'Location tag has no locations',
      detail: 'tagSlug resolves to zero locations in this practice rollup',
    })
  })

  it('403 when the caller has no non-clinical grant', async () => {
    const nonePrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      effectiveOrgId: 10,
      nonclinicalScope: { kind: 'none' },
    })
    const { res, bag } = makeRes()
    await controller.getActuals(makeReq(nonePrincipal, { horizon: 'T3' }), res, vi.fn())
    expect(bag.status).toBe(403)
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('defaults unit-scoped actuals to the granted location set', async () => {
    const unitPrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      effectiveOrgId: 10,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [7],
        operatingUnitSlugs: ['waterloo'],
        locationIds: [101, 102],
      },
    })
    const { res } = makeRes()
    await controller.getActuals(makeReq(unitPrincipal, { horizon: 'T3' }), res, vi.fn())
    expect(getActuals).toHaveBeenCalledWith(10, 'T3', {
      locationIds: [101, 102],
      scopeKind: 'operating_unit',
      scopeSlug: undefined,
      homeOrgId: 10,
      operatorGrant: false,
    })
  })

  it('404 when a unit-scoped caller requests an out-of-scope location', async () => {
    const unitPrincipal = testPrincipal({
      userId: 1,
      orgId: 10,
      effectiveOrgId: 10,
      nonclinicalScope: {
        kind: 'units',
        operatingUnitIds: [7],
        operatingUnitSlugs: ['waterloo'],
        locationIds: [101, 102],
      },
    })
    const { res, bag } = makeRes()
    await controller.getActuals(
      makeReq(unitPrincipal, { horizon: 'T3', locationId: '999' }),
      res,
      vi.fn(),
    )
    expect(bag.status).toBe(404)
    expect(getActuals).not.toHaveBeenCalled()
  })

  it('group unit actuals merge member locations across practices and exclude Unattributed', async () => {
    const groupPrincipal = testPrincipal({
      userId: 1,
      orgId: 50,
      effectiveOrgId: 50,
    })
    resolvePracticeOrgs.mockResolvedValue({
      orgIds: [10, 11],
      orgSlugs: ['practice-a', 'practice-b'],
    })
    ouFindOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 9, slug: 'waterloo', orgId: 50, deactivatedAt: null })
    orgFindOne.mockResolvedValue({ id: 50, isPracticeGroup: true })
    expandOperatingUnitToLocationIds.mockResolvedValue([101, 201])
    locationFind.mockResolvedValue([
      { id: 101, orgId: 10 },
      { id: 201, orgId: 11 },
    ])
    const { res } = makeRes()
    await controller.getActuals(
      makeReq(groupPrincipal, { horizon: 'T3', operatingUnitSlug: 'waterloo' }),
      res,
      vi.fn(),
    )
    expect(expandOperatingUnitToLocationIds).toHaveBeenCalledWith(dataSource, 9)
    expect(getActuals).toHaveBeenCalledWith(50, 'T3', {
      locationIds: [101, 201],
      scopeKind: 'operating_unit',
      scopeSlug: 'waterloo',
      homeOrgId: 50,
      operatorGrant: false,
    })
  })
})
