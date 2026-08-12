import { describe, expect, it, vi } from 'vitest'
import {
  queryActiveDatabaseMonthlySeries,
  queryVcpPlannerActiveDatabaseActuals,
} from '../vcpPlannerActiveDatabaseActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryActiveDatabaseMonthlySeries', () => {
  it('returns ordered monthly snapshots for T3 from one set-based location query', async () => {
    // T3 ending May 2026 → months 2,3,4 (0-based). Sum across locations per month.
    const query = vi.fn().mockResolvedValue([
      { year: 2026, month: 2, locationId: 1, count: 60 },
      { year: 2026, month: 2, locationId: 2, count: 40 },
      { year: 2026, month: 3, locationId: 1, count: 150 },
      { year: 2026, month: 4, locationId: 1, count: 200 },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = { query }

    const series = await queryActiveDatabaseMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series).toHaveLength(3)
    expect(series[0]).toEqual({
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      count: 100,
    })
    expect(series[2]).toEqual({
      periodStart: '2026-05-01',
      periodEnd: '2026-05-31',
      count: 200,
    })
    expect(query).toHaveBeenCalledTimes(1)
    const [sql] = query.mock.calls[0] as [string]
    expect(sql).toContain('WITH snapshots AS')
    expect(sql).toContain('visit.visit_anchor_at')
  })
})

describe('queryVcpPlannerActiveDatabaseActuals', () => {
  it('uses last month snapshot as activeDatabaseCountActual', async () => {
    const query = vi.fn().mockResolvedValue([
      { year: 2026, month: 2, locationId: 1, count: 100 },
      { year: 2026, month: 3, locationId: 1, count: 150 },
      { year: 2026, month: 4, locationId: 1, count: 200 },
    ])

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = { query }

    const result = await queryVcpPlannerActiveDatabaseActuals(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(result.activeDatabaseCountActual).toBe(200)
    expect(result.activeDatabaseMonthlySeries).toHaveLength(3)
    expect(result.activeDatabaseMonthlySeries.at(-1)?.count).toBe(200)
  })

  it('binds locationIds with IN when filtering locations', async () => {
    const query = vi.fn().mockResolvedValue([
      { year: 2026, month: 2, locationId: 42, count: 10 },
      { year: 2026, month: 3, locationId: 42, count: 20 },
      { year: 2026, month: 4, locationId: 43, count: 30 },
    ])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))

    await queryVcpPlannerActiveDatabaseActuals({ query } as never, {
      orgIds: [10],
      window,
      locationIds: [42, 43],
    })

    const [sql, binds] = query.mock.calls[0] as [string, unknown[]]
    expect(sql).toContain('ranked.location_id IN (?)')
    expect(binds.at(-1)).toEqual([42, 43])
  })
})
