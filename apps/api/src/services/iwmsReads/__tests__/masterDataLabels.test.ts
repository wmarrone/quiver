import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { Contact } from '../../../entities/Contact'
import { Vendor } from '../../../entities/Vendor'
import { loadContactLabels, loadVendorLabels } from '../masterDataLabels'

type FindOptions = { where: Record<string, unknown>; select: string[] }

function dataSource(rowsByEntity: Map<unknown, unknown[]>) {
  const calls: { entity: unknown; options: FindOptions }[] = []
  const ds = {
    getRepository: (entity: unknown) => ({
      find: vi.fn(async (options: FindOptions) => {
        calls.push({ entity, options })
        return rowsByEntity.get(entity) ?? []
      }),
    }),
  } as unknown as DataSource
  return { ds, calls }
}

describe('master-data labels for linked records', () => {
  it('names a vendor by its stored id without filtering on the caller org', async () => {
    const { ds, calls } = dataSource(
      new Map([
        [Vendor, [{ id: 7, slug: 'childvendor', name: 'Child Lease Co', deactivatedAt: null }]],
      ]),
    )
    const labels = await loadVendorLabels(ds, [7, 7, null])
    expect(labels.get(7)).toEqual({
      slug: 'childvendor',
      name: 'Child Lease Co',
      deactivated: false,
    })
    expect(calls).toHaveLength(1)
    expect(Object.keys(calls[0]!.options.where)).toEqual(['id'])
    for (const field of ['phone', 'addressLine1', 'notes']) {
      expect(calls[0]!.options.select).not.toContain(field)
    }
  })

  it('composes a contact display name and title and never selects email, phone, or notes', async () => {
    const { ds, calls } = dataSource(
      new Map([
        [
          Contact,
          [
            {
              id: 3,
              slug: 'childcontact',
              prefix: 'Dr.',
              firstName: 'Pat',
              lastName: 'Child',
              suffix: null,
              title: 'Office manager',
              deactivatedAt: new Date('2026-01-01T00:00:00Z'),
            },
          ],
        ],
      ]),
    )
    const labels = await loadContactLabels(ds, [3])
    expect(labels.get(3)).toEqual({
      slug: 'childcontact',
      displayName: 'Dr. Pat Child',
      title: 'Office manager',
      deactivated: true,
    })
    expect(Object.keys(calls[0]!.options.where)).toEqual(['id'])
    for (const field of ['email', 'phone', 'phoneExt', 'notes']) {
      expect(calls[0]!.options.select).not.toContain(field)
    }
  })

  it('skips the query when no record links a vendor or contact', async () => {
    const { ds, calls } = dataSource(new Map())
    expect((await loadVendorLabels(ds, [])).size).toBe(0)
    expect((await loadContactLabels(ds, [null])).size).toBe(0)
    expect(calls).toHaveLength(0)
  })
})
