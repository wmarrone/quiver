import { describe, expect, it, vi } from 'vitest'
import {
  queryActiveDatabaseMonthlySeries,
  queryVcpPlannerActiveDatabaseActuals,
} from '../vcpPlannerActiveDatabaseActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryActiveDatabaseMonthlySeries', () => {
  it('returns ordered monthly snapshots for T3', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ activeCount: '100' }])
      .mockResolvedValueOnce([{ activeCount: '150' }])
      .mockResolvedValueOnce([{ activeCount: '200' }])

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
    expect(query).toHaveBeenCalledTimes(3)
  })
})

describe('queryVcpPlannerActiveDatabaseActuals', () => {
  it('uses last month snapshot as activeDatabaseCountActual', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ activeCount: '100' }])
      .mockResolvedValueOnce([{ activeCount: '150' }])
      .mockResolvedValueOnce([{ activeCount: '200' }])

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
})
