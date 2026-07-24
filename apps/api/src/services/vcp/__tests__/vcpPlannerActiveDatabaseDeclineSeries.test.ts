import { describe, expect, it, vi } from 'vitest'
import { queryActiveDatabaseDeclineMonthlySeries } from '../vcpPlannerActiveDatabaseDeclineActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('queryActiveDatabaseDeclineMonthlySeries', () => {
  it('returns three monthly snapshots for T3 with rate from prior month denominator', async () => {
    // Map prior-lookback end (exclusive) → prior active / fell-out so parallel month
    // queries stay deterministic under Promise.all.
    const priorByEndIso: Record<string, { active: string; fellOut: string }> = {
      '2026-03-01T00:00:00.000Z': { active: '1000', fellOut: '10' }, // prior = Feb
      '2026-04-01T00:00:00.000Z': { active: '990', fellOut: '8' }, // prior = Mar
      '2026-05-01T00:00:00.000Z': { active: '950', fellOut: '5' }, // prior = Apr
    }

    const query = vi.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('AS fellOutCount')) {
        const priorEnd = (params[2] as Date).toISOString()
        return [{ fellOutCount: priorByEndIso[priorEnd]?.fellOut ?? '0' }]
      }
      if (sql.includes('AS activeCount')) {
        const lookbackEnd = (params[2] as Date).toISOString()
        return [{ activeCount: priorByEndIso[lookbackEnd]?.active ?? '0' }]
      }
      return []
    })

    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const dataSource = { query }

    const series = await queryActiveDatabaseDeclineMonthlySeries(dataSource as never, {
      orgIds: [10],
      window,
    })

    expect(series).toHaveLength(3)
    expect(series[0]?.fellOutCount).toBe(10)
    expect(series[0]?.priorActiveCount).toBe(1000)
    expect(series[0]?.declineRatePercent).toBe(1)
    expect(series[1]?.declineRatePercent).toBe(0.8)
    expect(series[2]?.declineRatePercent).toBe(0.5)
    expect(query).toHaveBeenCalled()
  })
})
