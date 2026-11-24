import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY, EQUIPMENT_CATEGORY_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import type * as HostScope from '../../authz/nonclinicalHostScope'
import { getEquipment, listEquipment } from '../equipment'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))
vi.mock('../../authz/nonclinicalHostScope', async (importOriginal) => ({
  ...(await importOriginal<typeof HostScope>()),
  loadLocationIdsByEquipmentIds: vi.fn(async () => new Map([[1, [7]]])),
}))

const created = new Date('2026-01-01T00:00:00Z')

function equipment(deactivatedAt: Date | null, isSpare: boolean | number = false) {
  return {
    id: 1,
    slug: 'eq1',
    orgId: 4,
    category: EQUIPMENT_CATEGORY_BY_KEY.get('audiology')!.code,
    equipmentType: [...AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.values()][0]!.code,
    make: null,
    model: null,
    serialNumber: null,
    purchaseCostCents: null,
    currentValueCents: null,
    purchaseDate: null,
    warrantyExpiration: null,
    condition: null,
    isSpare,
    notes: null,
    calibrationDate: null,
    calibrationDueDate: null,
    assignedToUserId: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(row: unknown) {
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    andWhere: vi.fn(() => qb),
    innerJoin: () => qb,
    select: () => qb,
    addSelect: () => qb,
    getMany: async () => (row == null ? [] : [row]),
    getRawMany: async () => [{ equipmentId: 1, slug: 'loc1' }],
  }
  const ds = {
    getRepository: () => ({
      findOne: async () => row,
      find: async () => [],
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
  return { ds, qb }
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })
const otherUnit = testPrincipal({
  userId: 1,
  orgId: 4,
  nonclinicalScope: {
    kind: 'units',
    operatingUnitIds: [1],
    operatingUnitSlugs: ['u1'],
    locationIds: [9],
  },
})

describe('equipment reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listEquipment(dataSource(null).ds, noScope, {
      includeDeactivated: false,
      category: undefined,
    })
    const get = await getEquipment(dataSource(null).ds, noScope, {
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
    const bad = await getEquipment(dataSource(null).ds, principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getEquipment(dataSource(null).ds, principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Equipment slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Equipment slug is required' })
  })

  it('returns 404 for missing, deactivated, and out-of-unit equipment', async () => {
    const missing = await getEquipment(dataSource(null).ds, principal, {
      slug: 'eq1',
      includeDeactivated: false,
    })
    const hidden = await getEquipment(dataSource(equipment(created)).ds, principal, {
      slug: 'eq1',
      includeDeactivated: false,
    })
    const outOfUnit = await getEquipment(dataSource(equipment(null)).ds, otherUnit, {
      slug: 'eq1',
      includeDeactivated: false,
    })
    for (const result of [missing, hidden, outOfUnit]) {
      expect(result).toMatchObject({
        status: 404,
        type: '/problems/not-found',
        title: 'Equipment not found',
      })
      expect(result).not.toHaveProperty('scopeDenial')
    }
  })

  it('reads a stored 1 as spare and a stored 0 as not', async () => {
    const on = await getEquipment(dataSource(equipment(null, 1)).ds, principal, {
      slug: 'eq1',
      includeDeactivated: false,
    })
    const off = await getEquipment(dataSource(equipment(null, 0)).ds, principal, {
      slug: 'eq1',
      includeDeactivated: false,
    })
    expect(on).toMatchObject({ kind: 'ok', body: { isSpare: true } })
    expect(off).toMatchObject({ kind: 'ok', body: { isSpare: false } })
  })

  it('gets equipment with location slugs', async () => {
    const result = await getEquipment(dataSource(equipment(created)).ds, principal, {
      slug: 'eq1',
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: { slug: 'eq1', category: 'audiology', locationSlugs: ['loc1'] },
    })
  })

  it('lists equipment, ignores an unknown category, and hides out-of-unit rows', async () => {
    const { ds, qb } = dataSource(equipment(null))
    const result = await listEquipment(ds, principal, {
      includeDeactivated: true,
      category: 'bogus',
    })
    expect(qb.andWhere).not.toHaveBeenCalled()
    expect(result).toMatchObject({ kind: 'ok', body: [{ slug: 'eq1', ownerOrgSlug: '' }] })
    const scoped = await listEquipment(dataSource(equipment(null)).ds, otherUnit, {
      includeDeactivated: false,
      category: 'audiology',
    })
    expect(scoped).toEqual({ kind: 'ok', body: [] })
  })
})
