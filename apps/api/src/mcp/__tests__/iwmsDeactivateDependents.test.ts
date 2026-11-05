import { describe, expect, it } from 'vitest'
import type { EntityManager } from 'typeorm'
import {
  assignedLocationCount,
  contactDeactivateDependents,
  recordIdBySlug,
  vendorDeactivateDependents,
} from '../iwmsDeactivateDependents'

type Fixture = {
  kind: 'vendor_contract' | 'ops_license' | 'profile' | 'vendor' | 'assignment'
  deactivated?: boolean
  vendorId?: number
  contactId?: number
  ownerId?: number
  primaryId?: number
  tagId?: number
}

function matches(sql: string, row: Fixture, params: unknown[]): boolean {
  const activeOnly = /deactivated_at`?\s+IS NULL/i.test(sql)
  if (activeOnly && row.deactivated === true) return false
  const id = Number(params[0])
  if (sql.includes('location_tag_assignment')) {
    return row.kind === 'assignment' && row.tagId === id
  }
  if (sql.includes('vendor_contract') && sql.includes('vendor_id')) {
    return row.kind === 'vendor_contract' && row.vendorId === id
  }
  if (sql.includes('vendor_contract') && sql.includes('contact_id')) {
    return row.kind === 'vendor_contract' && row.contactId === id
  }
  if (sql.includes('ops_license')) return row.kind === 'ops_license' && row.contactId === id
  if (sql.includes('org_operational_profile')) {
    return row.kind === 'profile' && (row.ownerId === id || row.primaryId === id)
  }
  if (sql.includes('FROM `vendor`')) return row.kind === 'vendor' && row.contactId === id
  return false
}

function manager(rows: Fixture[]): EntityManager {
  return {
    query: async (sql: string, params: unknown[] = []) => {
      const n = rows.filter((row) => matches(sql, row, params)).length
      return [{ n }]
    },
  } as unknown as EntityManager
}

describe('deactivation dependents', () => {
  it('counts each vendor and contact column, and ignores a deactivated row', async () => {
    const rows: Fixture[] = [
      { kind: 'vendor_contract', vendorId: 4 },
      { kind: 'vendor_contract', vendorId: 4, deactivated: true },
      { kind: 'vendor_contract', vendorId: 9 },
      { kind: 'ops_license', contactId: 8 },
      { kind: 'ops_license', contactId: 8, deactivated: true },
      { kind: 'profile', ownerId: 8 },
      { kind: 'profile', primaryId: 8, deactivated: true },
      { kind: 'vendor', contactId: 8 },
      { kind: 'vendor', contactId: 8, deactivated: true },
      { kind: 'vendor_contract', contactId: 8 },
      { kind: 'vendor_contract', contactId: 8, deactivated: true },
      { kind: 'assignment', tagId: 3 },
      { kind: 'assignment', tagId: 3 },
    ]
    const db = manager(rows)
    await expect(vendorDeactivateDependents(db, 4)).resolves.toEqual({
      activeVendorContractCount: 1,
    })
    await expect(contactDeactivateDependents(db, 8)).resolves.toEqual({
      activeOpsLicenseCount: 1,
      activeOrgProfileCount: 1,
      activeVendorCount: 1,
      activeVendorContractCount: 1,
    })
    await expect(assignedLocationCount(db, 3)).resolves.toBe(2)
    await expect(vendorDeactivateDependents(db, 4)).resolves.toEqual({
      activeVendorContractCount: 1,
    })
  })

  it('counts one org profile once when both contact columns match', async () => {
    const db = manager([{ kind: 'profile', ownerId: 8, primaryId: 8 }])
    await expect(contactDeactivateDependents(db, 8)).resolves.toMatchObject({
      activeOrgProfileCount: 1,
    })
  })

  it('treats a missing or unreadable count as zero and resolves a slug only for a real id', async () => {
    const empty = { query: async () => null } as unknown as EntityManager
    await expect(assignedLocationCount(empty, 1)).resolves.toBe(0)
    const bad = { query: async () => [{ n: 'none' }] } as unknown as EntityManager
    await expect(assignedLocationCount(bad, 1)).resolves.toBe(0)
    const db = {
      query: async (sql: string) => (sql.includes('SELECT `id`') ? [{ id: 'nope' }] : []),
    } as unknown as EntityManager
    await expect(recordIdBySlug(db, 'equipment', 'ab12')).resolves.toBeNull()
    await expect(recordIdBySlug(db, 'vendor', 'ab12')).resolves.toBeNull()
    const found = {
      query: async () => [{ id: 6 }],
    } as unknown as EntityManager
    await expect(recordIdBySlug(found, 'contact', 'ab12')).resolves.toBe(6)
  })
})
