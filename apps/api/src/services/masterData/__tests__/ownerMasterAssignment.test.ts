import type { DataSource, FindOperator } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Contact } from '../../../entities/Contact'
import { Vendor } from '../../../entities/Vendor'
import {
  ASSIGNMENT_NOT_FOUND,
  applyMasterAssignment,
  resolveOwnerMasterAssignment,
  type AssignmentAudit,
  type MasterAssignment,
} from '../ownerMasterAssignment'

// Practice A (10) and practice B (11) share practice-group network 1. Practice C (12) is alone.
const SCOPES: Record<number, number[]> = { 10: [10, 1], 11: [11, 1], 12: [12] }

vi.mock('../resolveMasterDataScope', () => ({
  resolveMasterDataScopeOrgIds: vi.fn(async (_ds: unknown, orgId: number) => SCOPES[orgId] ?? []),
}))

type Row = { id: number; slug: string; orgId: number; deactivatedAt: Date | null }
const OFF = new Date('2026-01-01T00:00:00Z')

const ROWS: Row[] = [
  { id: 1, slug: 'avendor', orgId: 10, deactivatedAt: null },
  { id: 2, slug: 'aold', orgId: 10, deactivatedAt: OFF },
  { id: 3, slug: 'groupvendor', orgId: 1, deactivatedAt: null },
  { id: 4, slug: 'groupold', orgId: 1, deactivatedAt: OFF },
  { id: 5, slug: 'bvendor', orgId: 11, deactivatedAt: null },
  { id: 6, slug: 'anew', orgId: 10, deactivatedAt: null },
]

type Where = { id?: number; slug?: string; orgId?: FindOperator<number> }

function fakeDataSource(): DataSource {
  const findOne = vi.fn(async ({ where }: { where: Where }) => {
    const row = ROWS.find((r) => {
      if (where.id != null) return r.id === where.id
      const orgIds = where.orgId?.value as unknown as number[]
      return r.slug === where.slug && orgIds.includes(r.orgId)
    })
    return row ?? null
  })
  return {
    getRepository: (entity: unknown) => {
      if (entity !== Vendor && entity !== Contact) throw new Error('unexpected entity')
      return { findOne }
    },
  } as unknown as DataSource
}

let ds: DataSource
beforeEach(() => {
  ds = fakeDataSource()
})

function resolve(input: {
  ownerOrgId: number
  ownerChanged?: boolean
  storedId: number | null
  submitted: string | null | undefined
}) {
  return resolveOwnerMasterAssignment(ds, 'vendor', { ownerChanged: false, ...input })
}

describe('QVR-178-UNIT-01 owner-scoped vendor and contact resolution', () => {
  it('keeps the stored row when the key is omitted and the owner is unchanged', async () => {
    expect(await resolve({ ownerOrgId: 10, storedId: 1, submitted: undefined })).toEqual({
      kind: 'keep',
    })
  })

  it('re-validates an omitted key on an owner move', async () => {
    // Group vendor stays valid moving A -> B; A's own vendor does not.
    expect(
      await resolve({ ownerOrgId: 11, ownerChanged: true, storedId: 3, submitted: undefined }),
    ).toEqual({ kind: 'keep' })
    expect(
      await resolve({ ownerOrgId: 11, ownerChanged: true, storedId: 1, submitted: undefined }),
    ).toEqual(ASSIGNMENT_NOT_FOUND.vendor)
  })

  it('clears on null and reports the old slug', async () => {
    expect(await resolve({ ownerOrgId: 10, storedId: 1, submitted: null })).toEqual({
      kind: 'clear',
      fromSlug: 'avendor',
    })
  })

  it('accepts an unchanged deactivated stored slug without a scope lookup', async () => {
    // Stored row is outside C's scope, so a scope lookup would refuse it.
    expect(await resolve({ ownerOrgId: 12, storedId: 2, submitted: 'aold' })).toEqual({
      kind: 'keep',
    })
  })

  it('sets a different active slug in the owner scope, including the practice group', async () => {
    expect(await resolve({ ownerOrgId: 10, storedId: 1, submitted: 'anew' })).toEqual({
      kind: 'set',
      id: 6,
      fromSlug: 'avendor',
      toSlug: 'anew',
    })
    expect(await resolve({ ownerOrgId: 10, storedId: 1, submitted: 'groupvendor' })).toMatchObject({
      kind: 'set',
      id: 3,
    })
  })

  it('refuses a different deactivated slug, an out-of-scope slug, and a missing slug', async () => {
    for (const submitted of ['groupold', 'bvendor', 'nosuchvendor']) {
      expect(await resolve({ ownerOrgId: 10, storedId: 1, submitted })).toEqual(
        ASSIGNMENT_NOT_FOUND.vendor,
      )
    }
  })

  it('re-validates an unchanged slug on an owner move', async () => {
    expect(
      await resolve({ ownerOrgId: 11, ownerChanged: true, storedId: 1, submitted: 'avendor' }),
    ).toEqual(ASSIGNMENT_NOT_FOUND.vendor)
  })

  it('D10: keeps a deactivated current row across a move only when it is in the new scope', async () => {
    expect(
      await resolve({ ownerOrgId: 11, ownerChanged: true, storedId: 4, submitted: 'groupold' }),
    ).toEqual({ kind: 'keep' })
    expect(
      await resolve({ ownerOrgId: 12, ownerChanged: true, storedId: 4, submitted: 'groupold' }),
    ).toEqual(ASSIGNMENT_NOT_FOUND.vendor)
    expect(
      await resolve({ ownerOrgId: 12, ownerChanged: true, storedId: 4, submitted: undefined }),
    ).toEqual(ASSIGNMENT_NOT_FOUND.vendor)
  })

  it('resolves contacts with the same rules', async () => {
    expect(
      await resolveOwnerMasterAssignment(ds, 'contact', {
        ownerOrgId: 10,
        ownerChanged: false,
        storedId: null,
        submitted: 'bvendor',
      }),
    ).toEqual(ASSIGNMENT_NOT_FOUND.contact)
  })
})

describe('QVR-178-UNIT-02 generic refusal', () => {
  it('uses one body per entity with no detail', async () => {
    const missing = await resolve({ ownerOrgId: 10, storedId: null, submitted: 'nosuchvendor' })
    const outOfScope = await resolve({ ownerOrgId: 10, storedId: null, submitted: 'bvendor' })
    const deactivated = await resolve({ ownerOrgId: 10, storedId: null, submitted: 'aold' })
    expect(outOfScope).toStrictEqual(missing)
    expect(deactivated).toStrictEqual(missing)
    expect(missing).toStrictEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Vendor not found',
    })
    expect(ASSIGNMENT_NOT_FOUND.contact).toStrictEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Contact not found',
    })
  })
})

describe('QVR-178-UNIT-03 applying a resolution', () => {
  function apply(assignment: MasterAssignment, entity: 'vendor' | 'contact') {
    const changed: string[] = []
    const audit: AssignmentAudit = {}
    const ids: (number | null)[] = []
    applyMasterAssignment(assignment, entity, { changed, audit, setId: (id) => ids.push(id) })
    return { changed, audit, ids }
  }

  it('changes nothing on keep', () => {
    expect(apply({ kind: 'keep' }, 'vendor')).toEqual({ changed: [], audit: {}, ids: [] })
  })

  it('records one changed key and slug-only diffs on set and clear', () => {
    expect(apply({ kind: 'set', id: 6, fromSlug: 'avendor', toSlug: 'anew' }, 'vendor')).toEqual({
      changed: ['vendorSlug'],
      audit: { vendorChange: { from: 'avendor', to: 'anew' } },
      ids: [6],
    })
    expect(apply({ kind: 'clear', fromSlug: 'acontact' }, 'contact')).toEqual({
      changed: ['contactSlug'],
      audit: { contactChange: { from: 'acontact', to: null } },
      ids: [null],
    })
  })
})
