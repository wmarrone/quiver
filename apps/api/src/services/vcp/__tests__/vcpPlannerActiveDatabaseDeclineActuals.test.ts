import { describe, expect, it } from 'vitest'
import {
  averageDeclineRatePercent,
  computeDeclineRatePercent,
  priorUtcMonth,
} from '../vcpPlannerActiveDatabaseDeclineActuals'

describe('computeDeclineRatePercent', () => {
  it('uses prior month active count as denominator (Jan 1000, Feb lost 100 → 10%)', () => {
    expect(computeDeclineRatePercent(100, 1000)).toBe(10)
  })

  it('returns null when prior active count is zero', () => {
    expect(computeDeclineRatePercent(0, 0)).toBeNull()
  })
})

describe('averageDeclineRatePercent', () => {
  it('averages monthly rates to one decimal', () => {
    expect(
      averageDeclineRatePercent([
        { declineRatePercent: 5 },
        { declineRatePercent: 3 },
        { declineRatePercent: 4 },
      ]),
    ).toBe(4)
  })

  it('returns null when no rates are available', () => {
    expect(averageDeclineRatePercent([{ declineRatePercent: null }])).toBeNull()
  })
})

describe('priorUtcMonth', () => {
  it('returns previous calendar month', () => {
    expect(priorUtcMonth(2026, 2)).toEqual({ year: 2026, month: 1 })
    expect(priorUtcMonth(2026, 0)).toEqual({ year: 2025, month: 11 })
  })
})
