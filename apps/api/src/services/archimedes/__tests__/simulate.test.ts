import { describe, expect, it } from 'vitest'
import { DEFAULT_INPUTS } from '../defaults'
import { runSimulate } from '../runSimulate'
import { simulateArchimedes } from '../simulate'

describe('simulateArchimedes', () => {
  it('with defaults and 36 months returns sensible KPIs', () => {
    const sim = simulateArchimedes(DEFAULT_INPUTS, 36)
    expect(sim.annualNow).toBeGreaterThan(0)
    expect(sim.utilNow).toBeGreaterThanOrEqual(0)
    expect(sim.utilNow).toBeLessThanOrEqual(1.5)
    expect(sim.series).toHaveLength(36)
  })

  it('capacity-bound: high demand + low hours → wastedNow > 0', () => {
    const sim = simulateArchimedes({ ...DEFAULT_INPUTS, availNew: 200, availableHours: 80 }, 36)
    expect(sim.wastedNow).toBeGreaterThan(0)
  })

  it('demand-bound: low demand + high hours → wastedNow near 0', () => {
    const sim = simulateArchimedes(
      { ...DEFAULT_INPUTS, availNew: 5, availableHours: 200, tpaNew: 0 },
      36,
    )
    expect(sim.wastedNow).toBeLessThan(0.01)
  })

  it('TPA off → tpaRevShareNow === 0 and series[0].revTpa === 0', () => {
    const sim = simulateArchimedes({ ...DEFAULT_INPUTS, tpaEnabled: false }, 36)
    expect(sim.tpaRevShareNow).toBe(0)
    expect(sim.series[0]!.revTpa).toBe(0)
  })

  it('exposes monthly channel HAID on series and now/final sim fields', () => {
    const sim = simulateArchimedes(DEFAULT_INPUTS, 36)
    const first = sim.series[0]!
    const last = sim.series[sim.series.length - 1]!
    expect(first.haidPriv + first.haidTpa).toBeCloseTo(first.newBuyers + first.repurchasers, 5)
    expect(first.haidPriv).toBeGreaterThanOrEqual(first.buyersPriv)
    expect(first.haidTpa).toBeGreaterThanOrEqual(first.fitsTpa)
    expect(sim.haidPrivNow).toBe(first.haidPriv)
    expect(sim.haidTpaNow).toBe(first.haidTpa)
    expect(sim.haidPrivFinal).toBe(last.haidPriv)
    expect(sim.haidTpaFinal).toBe(last.haidTpa)
  })

  it('existingSeenRate < 1 frees capacity the whole-database assumption over-consumes', () => {
    // Large database × full timeOnExisting saturates capacity when we (wrongly)
    // assume every DB patient is seen every year (existingSeenRate = 1).
    const base = {
      ...DEFAULT_INPUTS,
      activeDatabase: 2000,
      timeOnExisting: 120,
      availableHours: 200,
      availNew: 30,
      tpaNew: 0,
      usedHours: 0, // demand mode (simulate directly, no throughput resolution)
    }

    const saturated = simulateArchimedes({ ...base, existingSeenRate: 1 }, 12)
    expect(saturated.annualNow).toBe(0) // no capacity left for new patients
    expect(saturated.wastedNow).toBeGreaterThan(0)

    const calibrated = simulateArchimedes({ ...base, existingSeenRate: 0.3 }, 12)
    expect(calibrated.annualNow).toBeGreaterThan(0)
    expect(calibrated.utilNow).toBeLessThan(saturated.utilNow)
  })

  it('existingSeenRate defaults to 1 (whole DB seen once per year) when omitted', () => {
    const base = {
      ...DEFAULT_INPUTS,
      activeDatabase: 2000,
      timeOnExisting: 120,
      availableHours: 200,
      usedHours: 0,
    }
    const explicitOne = simulateArchimedes({ ...base, existingSeenRate: 1 }, 12)
    const omitted = simulateArchimedes({ ...base, existingSeenRate: undefined }, 12)
    expect(omitted.utilNow).toBeCloseTo(explicitOne.utilNow)
    expect(omitted.annualNow).toBe(explicitOne.annualNow)
  })
})

describe('runSimulate sensitivity', () => {
  it('improving closeRate by 10% produces positive impact for that lever', () => {
    // Demand-driven (throughput off) so close-rate gains are not capacity-capped away.
    const res = runSimulate({
      base: { ...DEFAULT_INPUTS, usedHours: 0 },
      horizon: 36,
      tornadoPct: 10,
      includeSensitivity: true,
      throughputSource: 'demand',
    })
    expect(res.sensitivity).not.toBeNull()
    const closeRow = res.sensitivity!.raw.find((r) => r.key === 'closeRate')
    expect(closeRow).toBeDefined()
    expect(closeRow!.impact).toBeGreaterThan(0)
  })
})

describe('runSimulate base line throughput anchoring', () => {
  // An under-utilized practice: measured used hours well below available hours.
  const underUtilized = {
    ...DEFAULT_INPUTS,
    availableHours: 200,
    usedHours: 100,
    activeDatabase: 800,
    timeOnExisting: 30,
    availNew: 10,
    tpaNew: 4,
  }

  it('baseThroughputSource "hours" pins Current below Max Utilization', () => {
    const res = runSimulate({
      base: underUtilized,
      horizon: 36,
      includeSensitivity: false,
      // Scenario-editing toggle is demand, but Current must stay hours-anchored.
      throughputSource: 'demand',
      baseThroughputSource: 'hours',
    })

    // Current projects at the measured used hours (~100), Full at available (200).
    expect(res.base.utilNow).toBeLessThan(0.99)
    expect(res.maxUtilization.utilNow).toBeGreaterThan(res.base.utilNow)
    // Distinct lines: Full cumulative revenue exceeds Current.
    expect(res.maxUtilization.cumRev).toBeGreaterThan(res.base.cumRev + 1)
  })

  it('base line falls back to throughputSource when baseThroughputSource is omitted', () => {
    const demandBase = runSimulate({
      base: underUtilized,
      horizon: 36,
      includeSensitivity: false,
      throughputSource: 'demand',
    })
    const hoursPinned = runSimulate({
      base: underUtilized,
      horizon: 36,
      includeSensitivity: false,
      throughputSource: 'demand',
      baseThroughputSource: 'hours',
    })

    // Demand mode leaves the entered opportunity mix as-is; hours mode scales it
    // to hit the measured used hours (~100). The two base lines therefore differ.
    expect(hoursPinned.base.cumRev).not.toBe(demandBase.base.cumRev)
    expect(hoursPinned.base.usedHoursResolved).toBeCloseTo(underUtilized.usedHours, 0)
    expect(demandBase.base.usedHoursResolved).not.toBeCloseTo(underUtilized.usedHours, 0)
  })

  it('applies a June hours override without resetting later months or starting DB', () => {
    const base = { ...DEFAULT_INPUTS, availableHours: 160, tpaEnabled: false, tpaNew: 0 }
    const monthly: Array<{ availableHours: number } | undefined> = Array.from(
      { length: 12 },
      () => undefined,
    )
    monthly[5] = { availableHours: 80 }
    const sim = simulateArchimedes(base, 12, monthly)
    const flat = simulateArchimedes(base, 12)

    expect(sim.series[5]!.util).not.toBeCloseTo(flat.series[5]!.util)
    expect(sim.series[4]!.util).not.toBeCloseTo(sim.series[5]!.util)
    // July inherits the 160h goal-state; starting DB is June's carry-forward, not a reset.
    expect(sim.series[6]!.DB).not.toBe(Math.round(base.activeDatabase))
  })

  it('never reassigns starting database from a monthly override', () => {
    const base = { ...DEFAULT_INPUTS, activeDatabase: 800 }
    const monthly = [{ activeDatabase: 10 } as never]
    const sim = simulateArchimedes(base, 3, monthly)
    expect(sim.series[0]!.DB).toBe(800)
  })
})
