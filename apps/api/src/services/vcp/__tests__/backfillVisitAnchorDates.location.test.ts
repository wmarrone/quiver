import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { backfillVisitAnchorDates } from '../backfillVisitAnchorDates'

describe('backfillVisitAnchorDates location scope', () => {
  it('does not update visits at other locations', async () => {
    const query = vi.fn().mockResolvedValue([])
    const ds = {
      query,
      getRepository: () => ({
        find: vi.fn().mockResolvedValue([]),
      }),
    } as unknown as DataSource

    await backfillVisitAnchorDates(ds, { orgIds: [4], locationIds: [9], force: true })

    const sql = String(query.mock.calls[0]?.[0])
    const binds = query.mock.calls[0]?.[1] as unknown[]
    expect(sql).toContain('location_id IN (?)')
    expect(binds).toContainEqual([9])
    expect(sql).not.toMatch(/location_id IS NULL/)
  })

  it('updates nothing when the location list is empty', async () => {
    const query = vi.fn()
    const ds = { query } as unknown as DataSource
    const updated = await backfillVisitAnchorDates(ds, {
      orgIds: [4],
      locationIds: [],
      force: true,
    })
    expect(updated).toBe(0)
    expect(query).not.toHaveBeenCalled()
  })

  it('keeps the org-wide update when location ids are omitted', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 3 })
    const ds = { query } as unknown as DataSource
    const updated = await backfillVisitAnchorDates(ds, { orgIds: [4], force: false })
    expect(updated).toBe(3)
    expect(String(query.mock.calls[0]?.[0])).not.toContain('location_id IN')
  })

  it('stops before the next visit row when the lease is lost', async () => {
    const stamp = new Date('2026-06-15T18:00:00.000Z')
    const page = [
      visitRow('1', stamp),
      visitRow('2', stamp),
    ]
    let selects = 0
    const query = vi.fn(async (sql: string) => {
      if (String(sql).includes('SELECT')) {
        selects += 1
        return selects === 1 ? page : []
      }
      return { affectedRows: 0 }
    })
    const update = vi.fn().mockResolvedValue(undefined)
    const ds = {
      query,
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'Location') return { find: vi.fn().mockResolvedValue([]) }
        return { update }
      },
    } as unknown as DataSource
    let checks = 0
    const throwIfLostLease = (): void => {
      checks += 1
      if (checks > 3) throw new Error('lost')
    }

    await expect(
      backfillVisitAnchorDates(ds, { orgIds: [4], force: true, throwIfLostLease }),
    ).rejects.toThrow('lost')

    expect(update).toHaveBeenCalledTimes(1)
    expect(update).toHaveBeenCalledWith({ id: '1' }, expect.any(Object))
  })
})

function visitRow(id: string, scheduledAt: Date) {
  return {
    id,
    locationId: null,
    scheduledAt,
    startedAt: null,
    visitAnchorDate: '2020-01-01',
    csvSourceUpdatedAt: null,
    sharedFieldsSourceUpdatedAt: null,
  }
}
