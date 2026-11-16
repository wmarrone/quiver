import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { getContact, listContacts } from '../contacts'

vi.mock('../../masterData/resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: vi.fn(async () => [4]),
}))

const created = new Date('2026-01-01T00:00:00Z')

function contact(deactivatedAt: Date | null) {
  return {
    id: 1,
    slug: 'con1',
    orgId: 4,
    prefix: null,
    firstName: 'Ada',
    lastName: 'Lovelace',
    suffix: null,
    email: null,
    phone: null,
    phoneExt: null,
    title: null,
    notes: null,
    deactivatedAt,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(row: unknown): DataSource {
  const qb = {
    where: () => qb,
    orderBy: () => qb,
    addOrderBy: () => qb,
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

describe('contact reads', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const list = await listContacts(dataSource(null), noScope, { includeDeactivated: false })
    const get = await getContact(dataSource(null), noScope, {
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
    const bad = await getContact(dataSource(null), principal, {
      slug: 'bad!',
      includeDeactivated: false,
    })
    const missing = await getContact(dataSource(null), principal, {
      slug: undefined,
      includeDeactivated: false,
    })
    expect(bad).toMatchObject({
      status: 400,
      detail: 'Contact slug must be 1–24 alphanumeric characters',
    })
    expect(missing).toMatchObject({ status: 400, detail: 'Contact slug is required' })
  })

  it('returns 404 for a missing contact and for a deactivated contact unless asked', async () => {
    const missing = await getContact(dataSource(null), principal, {
      slug: 'con1',
      includeDeactivated: false,
    })
    const hidden = await getContact(dataSource(contact(created)), principal, {
      slug: 'con1',
      includeDeactivated: false,
    })
    const shown = await getContact(dataSource(contact(created)), principal, {
      slug: 'con1',
      includeDeactivated: true,
    })
    expect(missing).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Contact not found',
    })
    expect(hidden).toMatchObject({ status: 404, title: 'Contact not found' })
    expect(shown).toMatchObject({
      kind: 'ok',
      body: { slug: 'con1', displayName: expect.any(String) },
    })
  })

  it('lists contacts', async () => {
    const result = await listContacts(dataSource(contact(null)), principal, {
      includeDeactivated: true,
    })
    expect(result).toMatchObject({ kind: 'ok', body: [{ slug: 'con1', deactivatedAt: null }] })
  })
})
