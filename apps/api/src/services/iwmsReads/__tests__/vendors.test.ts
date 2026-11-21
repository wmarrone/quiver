import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getVendor, listVendors } from '../vendors'

vi.mock('../../masterData/resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: vi.fn(async () => [4]),
}))

const created = new Date('2026-01-01T00:00:00Z')

function vendor(deactivatedAt: Date | null) {
  return {
    id: 1,
    slug: 'ven1',
    orgId: 4,
    name: 'Acme',
    website: null,
    phone: null,
    phoneExt: null,
    addressLine1: null,
    addressLine2: null,
    city: null,
    state: null,
    postalCode: null,
    country: null,
    notes: null,
    defaultContactId: 9,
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
      find: async () => [{ id: 9, slug: 'con9' }],
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })

describe('vendor reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listVendors(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getVendor(dataSource(null), noScope, {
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
    const bad = await getVendor(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getVendor(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Vendor slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Vendor slug is required' })
  })

  it('returns 404 for a missing vendor and for a deactivated vendor unless asked', async () => {
    const missing = await getVendor(dataSource(null), principal, {
      slug: 'ven1',
      includeDeactivated: false,
    })
    const hidden = await getVendor(dataSource(vendor(created)), principal, {
      slug: 'ven1',
      includeDeactivated: false,
    })
    const shown = await getVendor(dataSource(vendor(created)), principal, {
      slug: 'ven1',
      includeDeactivated: true,
    })
    expect(missing).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Vendor not found',
    })
    expect(hidden).toMatchObject({ status: 404, title: 'Vendor not found' })
    expect(shown).toMatchObject({
      kind: 'ok',
      body: { slug: 'ven1', defaultContactSlug: 'con9', country: 'US' },
    })
  })

  it('lists vendors with default contact slugs', async () => {
    const result = await listVendors(dataSource(vendor(null)), principal, {
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: [{ slug: 'ven1', defaultContactSlug: 'con9' }],
    })
  })
})
