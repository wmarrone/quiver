import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getLocation, listLocations } from '../locations'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))

const created = new Date('2026-01-01T00:00:00Z')

function location(deactivatedAt: Date | null) {
  return {
    id: 1,
    slug: 'loc1',
    orgId: 4,
    name: 'North',
    type: 'physical',
    operatingUnitId: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(row: unknown): DataSource {
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    andWhere: vi.fn(() => qb),
    innerJoin: () => qb,
    select: () => qb,
    addSelect: () => qb,
    getMany: async () => (row == null ? [] : [row]),
    getRawMany: async () => [],
  }
  return {
    getRepository: () => ({
      findOne: async () => row,
      find: async () => [],
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })
function unitScope(locationIds: number[]) {
  return testPrincipal({
    userId: 1,
    orgId: 4,
    nonclinicalScope: { kind: 'units', operatingUnitIds: [], operatingUnitSlugs: [], locationIds },
  })
}

describe('location reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listLocations(dataSource(null), noScope, {
      includeDeactivated: false,
      type: 'bad',
    })
    const get = await getLocation(dataSource(null), noScope, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    for (const result of [list, get]) {
      expect(result).toMatchObject({
        kind: 'problem',
        status: 403,
        type: '/problems/operating-unit-scope-required',
        scopeDenial: true,
      })
    }
  })

  it('rejects an invalid type unless the unit scope has no locations', async () => {
    const bad = await listLocations(dataSource(null), principal, {
      includeDeactivated: false,
      type: 'bad',
    })
    const array = await listLocations(dataSource(null), principal, {
      includeDeactivated: false,
      type: ['physical'],
    })
    const empty = await listLocations(dataSource(null), unitScope([]), {
      includeDeactivated: false,
      type: 'bad',
    })
    for (const result of [bad, array]) {
      expect(result).toMatchObject({
        status: 400,
        title: 'Invalid query',
        detail: 'type must be physical or virtual',
      })
    }
    expect(empty).toEqual({ kind: 'ok', body: [] })
  })

  it('rejects a malformed or missing slug after the scope check', async () => {
    const bad = await getLocation(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getLocation(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Location slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Location slug is required' })
  })

  it('returns 404 for a missing, deactivated, or out-of-unit location', async () => {
    const missing = await getLocation(dataSource(null), principal, {
      slug: 'loc1',
      includeDeactivated: false,
    })
    const hidden = await getLocation(dataSource(location(created)), principal, {
      slug: 'loc1',
      includeDeactivated: false,
    })
    const outOfUnit = await getLocation(dataSource(location(null)), unitScope([99]), {
      slug: 'loc1',
      includeDeactivated: false,
    })
    for (const result of [missing, hidden, outOfUnit]) {
      expect(result).toEqual({
        kind: 'problem',
        status: 404,
        type: '/problems/not-found',
        title: 'Location not found',
      })
    }
  })

  it('reads mortgage 1 as true, 0 as false, and null as null', async () => {
    for (const [hasMortgage, expected] of [
      [1, true],
      [0, false],
      [null, null],
    ] as const) {
      const result = await getLocation(dataSource({ ...location(null), hasMortgage }), principal, {
        slug: 'loc1',
        includeDeactivated: false,
      })
      expect(result).toMatchObject({ kind: 'ok', body: { hasMortgage: expected } })
    }
  })

  it('returns a deactivated location when asked and lists locations', async () => {
    const shown = await getLocation(dataSource(location(created)), principal, {
      slug: 'loc1',
      includeDeactivated: true,
    })
    const list = await listLocations(dataSource(location(null)), unitScope([1]), {
      includeDeactivated: false,
      type: 'physical',
    })
    expect(shown).toMatchObject({
      kind: 'ok',
      body: { slug: 'loc1', hours: [], tagSlugs: [], country: 'US' },
    })
    expect(list).toMatchObject({ kind: 'ok', body: [{ slug: 'loc1', operatingUnitSlug: null }] })
  })
})
