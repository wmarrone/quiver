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
