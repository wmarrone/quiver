import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getOperatingUnit, listOperatingUnits } from '../operatingUnits'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))
vi.mock('../../operational/expandOperatingUnit', () => ({
  loadGroupUnitMembersFor: vi.fn(async () => new Map()),
}))

const created = new Date('2026-01-01T00:00:00Z')

function unit(deactivatedAt: Date | null) {
  return {
    id: 1,
    slug: 'ou1',
    orgId: 4,
    name: 'North',
    code: null,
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
    getMany: async () => (row == null ? [] : [row]),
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
function unitScope(operatingUnitIds: number[]) {
  return testPrincipal({
    userId: 1,
    orgId: 4,
    nonclinicalScope: { kind: 'units', operatingUnitIds, operatingUnitSlugs: [], locationIds: [] },
  })
}

describe('operating unit reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listOperatingUnits(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getOperatingUnit(dataSource(null), noScope, {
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

  it('rejects a malformed or missing slug after the scope check', async () => {
    const bad = await getOperatingUnit(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getOperatingUnit(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Operating unit slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Operating unit slug is required' })
  })

  it('returns 404 for a missing or deactivated unit unless asked', async () => {
    const missing = await getOperatingUnit(dataSource(null), principal, {
      slug: 'ou1',
      includeDeactivated: false,
    })
    const hidden = await getOperatingUnit(dataSource(unit(created)), principal, {
      slug: 'ou1',
      includeDeactivated: false,
    })
    const shown = await getOperatingUnit(dataSource(unit(created)), principal, {
      slug: 'ou1',
      includeDeactivated: true,
    })
    for (const result of [missing, hidden]) {
      expect(result).toEqual({
        kind: 'problem',
        status: 404,
        type: '/problems/not-found',
        title: 'Not found',
        detail: 'Operating unit not found',
      })
    }
    expect(shown).toMatchObject({
      kind: 'ok',
      body: { slug: 'ou1', kind: 'leaf', ownerOrgSlug: '' },
    })
  })

  it('returns an out-of-unit 404 without a detail', async () => {
    const result = await getOperatingUnit(dataSource(unit(null)), unitScope([99]), {
      slug: 'ou1',
      includeDeactivated: false,
    })
    expect(result).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Operating unit not found',
    })
  })

  it('lists units, and nothing for an empty unit grant', async () => {
    const list = await listOperatingUnits(dataSource(unit(null)), unitScope([1]), {
      includeDeactivated: false,
    })
    const empty = await listOperatingUnits(dataSource(unit(null)), unitScope([]), {
      includeDeactivated: false,
    })
    expect(list).toMatchObject({ kind: 'ok', body: [{ slug: 'ou1', memberLeafUnits: [] }] })
    expect(empty).toEqual({ kind: 'ok', body: [] })
  })
})
