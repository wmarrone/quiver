import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { LICENSE_TYPE_BY_CODE, OPS_SCOPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getOpsLicense, listOpsLicenses } from '../opsLicenses'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))
vi.mock('../../authz/nonclinicalHostScope', () => ({
  loadAppliesToLocationIds: vi.fn(async () => new Map([[1, [9]]])),
}))

const created = new Date('2026-01-01T00:00:00Z')

function license(deactivatedAt: Date | null) {
  return {
    id: 1,
    slug: 'lic1',
    orgId: 4,
    scope: OPS_SCOPE_BY_KEY.get('practice')!.code,
    locationId: null,
    licenseType: [...LICENSE_TYPE_BY_CODE.keys()][0],
    issuingAuthority: null,
    licenseNumber: 'L-1',
    issuedDate: null,
    expirationDate: null,
    renewalDate: null,
    status: null,
    contactId: null,
    portalUrl: null,
    notes: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(row: unknown, extra: unknown[] = []): DataSource {
  const rows = row == null ? [] : [row, ...extra]
  const qb = {
    innerJoin: () => qb,
    select: () => qb,
    addSelect: () => qb,
    where: () => qb,
    orderBy: () => qb,
    andWhere: vi.fn(() => qb),
    getMany: async () => rows,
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
const otherUnit = testPrincipal({
  userId: 1,
  orgId: 4,
  nonclinicalScope: {
    kind: 'units',
    operatingUnitIds: [2],
    operatingUnitSlugs: ['u2'],
    locationIds: [5],
  },
})

describe('ops license reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listOpsLicenses(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getOpsLicense(dataSource(null), noScope, {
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
    const bad = await getOpsLicense(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getOpsLicense(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Ops license slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Ops license slug is required' })
  })

  it('returns 404 for a missing license and for a deactivated license unless asked', async () => {
    const missing = await getOpsLicense(dataSource(null), principal, {
      slug: 'lic1',
      includeDeactivated: false,
    })
    const hidden = await getOpsLicense(dataSource(license(created)), principal, {
      slug: 'lic1',
      includeDeactivated: false,
    })
    const shown = await getOpsLicense(dataSource(license(created)), principal, {
      slug: 'lic1',
      includeDeactivated: true,
    })
    expect(missing).toMatchObject({
      status: 404,
      type: '/problems/not-found',
      title: 'Ops license not found',
    })
    expect(hidden).toMatchObject({ status: 404, title: 'Ops license not found' })
    expect(shown).toMatchObject({
      kind: 'ok',
      body: { slug: 'lic1', scope: 'practice', ownerOrgSlug: '' },
    })
  })

  it('masks a license outside the caller unit grant as 404', async () => {
    const result = await getOpsLicense(dataSource(license(null)), otherUnit, {
      slug: 'lic1',
      includeDeactivated: false,
    })
    expect(result).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Ops license not found',
    })
  })

  it('lists a known license beside an unknown stored code', async () => {
    const known = license(null)
    const unknown = { ...license(null), id: 2, slug: 'licunknown', licenseType: 99 }
    const result = await listOpsLicenses(dataSource(known, [unknown]), principal, {
      includeDeactivated: true,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: [
        { slug: 'lic1', licenseType: 'business_operating', licenseTypeUnknown: null },
        { slug: 'licunknown', licenseType: null, licenseTypeUnknown: 'Unknown (code 99)' },
      ],
    })
    const got = await getOpsLicense(dataSource(unknown), principal, {
      slug: 'licunknown',
      includeDeactivated: true,
    })
    expect(got).toMatchObject({
      kind: 'ok',
      body: { licenseTypeUnknown: 'Unknown (code 99)' },
    })
  })

  it('lists visible licenses and drops out-of-unit rows', async () => {
    const all = await listOpsLicenses(dataSource(license(null)), principal, {
      includeDeactivated: true,
    })
    const scoped = await listOpsLicenses(dataSource(license(null)), otherUnit, {
      includeDeactivated: true,
    })
    expect(all).toMatchObject({ kind: 'ok', body: [{ slug: 'lic1', appliesToLocationSlugs: [] }] })
    expect(scoped).toEqual({ kind: 'ok', body: [] })
  })
})
