import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getLocationTag, listLocationTags } from '../locationTags'

vi.mock('../../operational/readableOpsScope', () => ({
  resolveReadableOpsScopeOrgIds: vi.fn(async () => [4]),
}))
vi.mock('../../operational/opsScopeWriteTarget', () => ({
  loadOrgOwnerLabels: vi.fn(async () => new Map()),
}))

const created = new Date('2026-01-01T00:00:00Z')

function tag(deactivatedAt: Date | null) {
  return {
    id: 1,
    slug: 'tag1',
    orgId: 4,
    name: 'North',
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
      createQueryBuilder: () => qb,
    }),
  } as unknown as DataSource
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })

describe('location tag reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listLocationTags(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getLocationTag(dataSource(null), noScope, {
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
    const bad = await getLocationTag(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getLocationTag(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Location tag slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Location tag slug is required' })
  })

  it('returns 404 for a missing tag and for a deactivated tag unless asked', async () => {
    const missing = await getLocationTag(dataSource(null), principal, {
      slug: 'tag1',
      includeDeactivated: false,
    })
    const hidden = await getLocationTag(dataSource(tag(created)), principal, {
      slug: 'tag1',
      includeDeactivated: false,
    })
    const shown = await getLocationTag(dataSource(tag(created)), principal, {
      slug: 'tag1',
      includeDeactivated: true,
    })
    expect(missing).toMatchObject({ status: 404, type: '/problems/not-found' })
    expect(hidden).toMatchObject({ status: 404, type: '/problems/not-found' })
    expect(shown).toMatchObject({ kind: 'ok', body: { slug: 'tag1', ownerOrgSlug: '' } })
  })

  it('lists tags with owner labels', async () => {
    const result = await listLocationTags(dataSource(tag(null)), principal, {
      includeDeactivated: true,
    })
    expect(result).toMatchObject({ kind: 'ok', body: [{ slug: 'tag1', deactivatedAt: null }] })
  })
})
