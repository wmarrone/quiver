import { describe, expect, it } from 'vitest'
import {
  computeDeclineRatePercent,
  pooledDeclineRatePercent,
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

describe('pooledDeclineRatePercent', () => {
  it('pools fell-out over prior active, to one decimal', () => {
    expect(
      pooledDeclineRatePercent([
        { fellOutCount: 10, priorActiveCount: 1000 },
        { fellOutCount: 40, priorActiveCount: 2000 },
      ]),
    ).toBe(1.7)
  })

  it('returns null when the prior active sum is zero', () => {
    expect(pooledDeclineRatePercent([{ fellOutCount: 0, priorActiveCount: 0 }])).toBeNull()
  })
})

describe('priorUtcMonth', () => {
  it('returns previous calendar month', () => {
    expect(priorUtcMonth(2026, 2)).toEqual({ year: 2026, month: 1 })
    expect(priorUtcMonth(2026, 0)).toEqual({ year: 2025, month: 11 })
  })
})
