import { describe, expect, it, vi } from 'vitest'
import {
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

describe('queryVcpPlannerUsedProviderHoursActuals', () => {
  it('returns null when orgIds is empty', async () => {
    const dataSource = { query: vi.fn() }
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerUsedProviderHoursActuals(dataSource as never, {
      orgIds: [],
      window,
    })
    expect(result).toEqual({ usedProviderHoursActual: null })
    expect(dataSource.query).not.toHaveBeenCalled()
  })

  it('sums visit durations and returns whole hours', async () => {
    const query = vi.fn().mockResolvedValue([{ totalMinutes: '7200' }])
    const window = trailingMonthWindow('T12', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerUsedProviderHoursActuals({ query } as never, {
      orgIds: [10],
      window,
    })
    expect(result).toEqual({ usedProviderHoursActual: 120 })
    expect(query).toHaveBeenCalledTimes(1)
    const sql = query.mock.calls[0]![0] as string
    const params = query.mock.calls[0]![1] as unknown[]
    expect(sql).toContain('SUM(')
    expect(sql).toContain('provider_ehr_user_id IS NOT NULL')
    expect(sql).toContain('scheduled_at')
    expect(params).toEqual([[10], window.startInclusive, window.endExclusive])
  })

  it('returns null when no qualifying visit minutes', async () => {
    const query = vi.fn().mockResolvedValue([{ totalMinutes: '0' }])
    const window = trailingMonthWindow('T3', new Date('2026-06-04T00:00:00.000Z'))
    const result = await queryVcpPlannerUsedProviderHoursActuals({ query } as never, {
      orgIds: [10],
      window,
    })
    expect(result).toEqual({ usedProviderHoursActual: null })
  })
})
