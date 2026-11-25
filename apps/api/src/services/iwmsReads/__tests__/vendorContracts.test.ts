import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { CONTRACT_TYPE_BY_KEY, OPS_SCOPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getVendorContract, listVendorContracts } from '../vendorContracts'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))
vi.mock('../../authz/nonclinicalHostScope', () => ({
  loadAppliesToLocationIds: vi.fn(async () => new Map([[1, [7]]])),
}))

const created = new Date('2026-01-01T00:00:00Z')

function contract(deactivatedAt: Date | null, autoRenew: boolean | number = false) {
  return {
    id: 1,
    slug: 'vc1',
    orgId: 4,
    scope: OPS_SCOPE_BY_KEY.get('practice')!.code,
    locationId: null,
    vendorId: 2,
    contractType: [...CONTRACT_TYPE_BY_KEY.values()][0]!.code,
    insuranceType: null,
    description: null,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactId: null,
    portalUrl: null,
    status: null,
    notes: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(row: unknown, extra: unknown[] = []): DataSource {
  const rows = row == null ? [] : [row, ...extra]
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    andWhere: vi.fn(() => qb),
    innerJoin: () => qb,
    select: () => qb,
    addSelect: () => qb,
    getMany: async () => rows,
    getRawMany: async () => [],
  }
  return {
    getRepository: () => ({
      findOne: async () => row,
      find: async () => [{ id: 2, slug: 'vendor1' }],
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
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

describe('vendor contract reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listVendorContracts(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getVendorContract(dataSource(null), noScope, {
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
    const bad = await getVendorContract(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getVendorContract(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Vendor contract slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Vendor contract slug is required' })
  })

  it('returns 404 for missing, deactivated, and out-of-unit contracts', async () => {
    const missing = await getVendorContract(dataSource(null), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    const hidden = await getVendorContract(dataSource(contract(created)), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    const outOfUnit = await getVendorContract(dataSource(contract(null)), otherUnit, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    for (const result of [missing, hidden, outOfUnit]) {
      expect(result).toMatchObject({
        status: 404,
        type: '/problems/not-found',
        title: 'Vendor contract not found',
      })
      expect(result).not.toHaveProperty('scopeDenial')
    }
  })

  it('gets a contract with its vendor slug', async () => {
    const result = await getVendorContract(dataSource(contract(created)), principal, {
      slug: 'vc1',
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: { slug: 'vc1', scope: 'practice', vendorSlug: 'vendor1' },
    })
  })

  it('reads a stored 1 as auto-renew and a stored 0 as not', async () => {
    const on = await getVendorContract(dataSource(contract(null, 1)), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    const off = await getVendorContract(dataSource(contract(null, 0)), principal, {
      slug: 'vc1',
      includeDeactivated: false,
    })
    expect(on).toMatchObject({ kind: 'ok', body: { autoRenew: true } })
    expect(off).toMatchObject({ kind: 'ok', body: { autoRenew: false } })
  })

  it('lists a known contract beside an unknown stored code', async () => {
    const known = contract(null)
    const unknown = {
      ...contract(null),
      id: 2,
      slug: 'vcunknown',
      contractType: 99,
      insuranceType: 21,
    }
    const result = await listVendorContracts(dataSource(known, [unknown]), principal, {
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: [
        {
          slug: 'vc1',
          contractType: 'rent',
          contractTypeUnknown: null,
          insuranceTypeUnknown: null,
        },
        {
          slug: 'vcunknown',
          contractType: null,
          contractTypeUnknown: 'Unknown (code 99)',
          insuranceType: null,
          insuranceTypeUnknown: 'Unknown (code 21)',
        },
      ],
    })
    const got = await getVendorContract(dataSource(unknown), principal, {
      slug: 'vcunknown',
      includeDeactivated: true,
    })
    expect(got).toMatchObject({
      kind: 'ok',
      body: { contractTypeUnknown: 'Unknown (code 99)', insuranceTypeUnknown: 'Unknown (code 21)' },
    })
  })

  it('lists contracts and hides out-of-unit rows', async () => {
    const result = await listVendorContracts(dataSource(contract(null)), principal, {
      includeDeactivated: true,
    })
    const scoped = await listVendorContracts(dataSource(contract(null)), otherUnit, {
      includeDeactivated: false,
    })
    expect(result).toMatchObject({ kind: 'ok', body: [{ slug: 'vc1', ownerOrgSlug: '' }] })
    expect(scoped).toEqual({ kind: 'ok', body: [] })
  })
})
