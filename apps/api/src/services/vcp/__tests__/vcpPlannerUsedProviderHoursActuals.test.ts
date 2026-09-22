import { describe, expect, it, vi } from 'vitest'
import {
  assembleUsedProviderHoursMonthlySeries,
  computeUsedProviderHoursActual,
  computeUtilizationActual,
  queryVcpPlannerUsedProviderHoursActuals,
} from '../vcpPlannerUsedProviderHoursActuals'
import { trailingMonthWindow } from '../vcpTrailingWindow'

describe('computeUsedProviderHoursActual', () => {
  it('converts total minutes to whole hours', () => {
    expect(computeUsedProviderHoursActual(7200)).toEqual({ usedProviderHoursActual: 120 })
  })

  it('returns null when total minutes is zero or non-finite', () => {
    expect(computeUsedProviderHoursActual(0)).toEqual({ usedProviderHoursActual: null })
    expect(computeUsedProviderHoursActual(-10)).toEqual({ usedProviderHoursActual: null })
    expect(computeUsedProviderHoursActual(Number.NaN)).toEqual({ usedProviderHoursActual: null })
  })
})

describe('computeUtilizationActual', () => {
  it('returns used ÷ available as a 0–100 percent', () => {
    expect(computeUtilizationActual(120, 160)).toBe(75)
  })

  it('returns null when either side is missing or available is zero', () => {
    expect(computeUtilizationActual(null, 160)).toBeNull()
    expect(computeUtilizationActual(120, null)).toBeNull()
    expect(computeUtilizationActual(120, 0)).toBeNull()
  })
})

describe('assembleUsedProviderHoursMonthlySeries', () => {
  it('zero-fills months and converts minutes to whole hours', () => {
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const series = assembleUsedProviderHoursMonthlySeries(window, [
      { year: 2026, month: 4, locationId: 1, totalMinutes: 3600 },
      { year: 2026, month: 5, locationId: 1, totalMinutes: 1800 },
      { year: 2026, month: 5, locationId: 2, totalMinutes: 1800 },
    ])
    expect(series).toEqual([
      { periodStart: '2026-03-01', periodEnd: '2026-03-31', hours: 0 },
      { periodStart: '2026-04-01', periodEnd: '2026-04-30', hours: 60 },
      { periodStart: '2026-05-01', periodEnd: '2026-05-31', hours: 60 },
    ])
  })
})

describe('queryVcpPlannerUsedProviderHoursActuals', () => {
  it('returns null actual and zero-filled series when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerUsedProviderHoursActuals(dataSource as never, {
      orgIds: [],
      window,
    })
    expect(result.usedProviderHoursActual).toBeNull()
    expect(result.usedProviderHoursMonthlySeries).toHaveLength(3)
    expect(result.usedProviderHoursMonthlySeries.every((point) => point.hours === 0)).toBe(true)
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('sums visit durations and returns whole hours plus monthly series', async () => {
    const query = vi.fn().mockResolvedValue([
      { year: 2025, month: 7, locationId: 1, totalMinutes: '3600' },
      { year: 2025, month: 8, locationId: 1, totalMinutes: '3600' },
    ])
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerUsedProviderHoursActuals({ query } as never, {
      orgIds: [10],
      window,
    })
    expect(result.usedProviderHoursActual).toBe(120)
    expect(result.usedProviderHoursMonthlySeries).toHaveLength(12)
    expect(
      result.usedProviderHoursMonthlySeries.find((p) => p.periodStart === '2025-07-01'),
    ).toEqual({
      periodStart: '2025-07-01',
      periodEnd: '2025-07-31',
      hours: 60,
    })
    expect(query).toHaveBeenCalledTimes(1)
    const sql = query.mock.calls[0]![0] as string
    const params = query.mock.calls[0]![1] as unknown[]
    expect(sql).toContain('SUM(')
    expect(sql).toContain('YEAR(')
    expect(sql).toContain('MONTH(')
    expect(sql).toContain('provider_ehr_user_id IS NOT NULL')
    expect(sql).toContain('scheduled_at')
    expect(params).toEqual([[10], window.startDateInclusive, window.endDateExclusive])
  })

  it('returns null when no qualifying visit minutes', async () => {
    const query = vi.fn().mockResolvedValue([])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerUsedProviderHoursActuals({ query } as never, {
      orgIds: [10],
      window,
    })
    expect(result.usedProviderHoursActual).toBeNull()
    expect(result.usedProviderHoursMonthlySeries.every((point) => point.hours === 0)).toBe(true)
  })
})
