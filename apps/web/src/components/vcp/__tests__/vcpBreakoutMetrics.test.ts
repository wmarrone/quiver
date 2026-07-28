import {
  availableHoursFromSim,
  finalRevPerHourFromSim,
  formatRelativeChangePct,
  hoursWeightedOps,
  relativeChange,
  relativeChangeTone,
} from '@/components/vcp/vcpBreakoutMetrics'
import type { ArchimedesSimResult } from '@quiver/types'
import { describe, expect, it } from 'vitest'

function sim(partial: Partial<ArchimedesSimResult>): ArchimedesSimResult {
  return {
    series: [],
    cumRev: 0,
    monthlyNow: 10_000,
    annualNow: 120_000,
    finalMonthly: 12_000,
    finalAnnual: 144_000,
    finalDB: 0,
    utilNow: 0.8,
    finalUtil: 0.9,
    wastedNow: 0,
    totalWasted: 0,
    wastedPrivNow: 0,
    wastedTpaNow: 0,
    haidPrivNow: 0,
    haidTpaNow: 0,
    haidPrivFinal: 0,
    haidTpaFinal: 0,
    revPerHourNow: 250,
    tpaRevShareNow: 0,
    availNewResolved: 0,
    tpaNewResolved: 0,
    usedHoursResolved: 32,
    ...partial,
  }
}

describe('vcpBreakoutMetrics', () => {
  it('derives available hours and final $/hour from the sim', () => {
    const s = sim({})
    expect(availableHoursFromSim(s)).toBe(40) // 10000 / 250
    expect(finalRevPerHourFromSim(s)).toBe(300) // 250 * (12000/10000)
  })

  it('keeps $/hour Δ% positive when monthly revenue grows even if used-hours echo is off', () => {
    const s = sim({
      monthlyNow: 10_000,
      finalMonthly: 12_000,
      revPerHourNow: 250,
      // Mismatched util echo that previously put final $/hour on a different hours basis.
      utilNow: 0.5,
      usedHoursResolved: 80,
    })
    const finalRph = finalRevPerHourFromSim(s)!
    expect(finalRph).toBeGreaterThan(s.revPerHourNow)
    expect(relativeChange(s.revPerHourNow, finalRph)).toBeCloseTo(0.2)
  })

  it('formats plan-vs-baseline relative change', () => {
    // Plan above baseline → positive even if plan itself declines over the horizon.
    expect(relativeChange(/* baseline */ 2_700_000, /* plan */ 2_847_696)).toBeCloseTo(
      (2_847_696 - 2_700_000) / 2_700_000,
    )
    expect(relativeChange(100, 80)).toBeCloseTo(-0.2)
    expect(formatRelativeChangePct(0.2)).toBe('+20%')
    expect(formatRelativeChangePct(-0.125)).toBe('−12%')
    expect(formatRelativeChangePct(-0.126)).toBe('−13%')
    expect(formatRelativeChangePct(0.001)).toBe('0%')
    expect(relativeChangeTone(0.2)).toBe('up')
    expect(relativeChangeTone(-0.1)).toBe('down')
  })

  it('hours-weights ops across units', () => {
    const totals = hoursWeightedOps([
      {
        sim: sim({
          utilNow: 0.5,
          usedHoursResolved: 20,
          revPerHourNow: 200,
          monthlyNow: 10_000,
          finalMonthly: 10_000,
          finalUtil: 0.6,
        }),
      },
      {
        sim: sim({
          utilNow: 1,
          usedHoursResolved: 40,
          revPerHourNow: 400,
          monthlyNow: 10_000,
          finalMonthly: 20_000,
          finalUtil: 0.8,
        }),
      },
    ])
    // hours from monthlyNow/revPerHourNow: 50 + 25 = 75
    expect(totals.revPerHourNow).toBeCloseTo((200 * 50 + 400 * 25) / 75)
    expect(totals.utilFinal).toBeCloseTo((0.6 * 50 + 0.8 * 25) / 75)
  })
})
