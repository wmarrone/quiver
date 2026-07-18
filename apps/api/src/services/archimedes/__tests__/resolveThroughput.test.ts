import { describe, expect, it } from 'vitest'
import { DEFAULT_INPUTS } from '../defaults'
import { resolveThroughputInputs } from '../resolveThroughput'
import { simulateArchimedes } from '../simulate'

describe('resolveThroughputInputs', () => {
  it('returns inputs unchanged when usedHours <= 0', () => {
    const inputs = { ...DEFAULT_INPUTS, usedHours: 0, availNew: 25, tpaNew: 12 }
    expect(resolveThroughputInputs(inputs, 36)).toEqual(inputs)
  })

  it('returns inputs unchanged when throughputSource is demand', () => {
    const inputs = { ...DEFAULT_INPUTS, usedHours: 160, availNew: 25, tpaNew: 12 }
    expect(resolveThroughputInputs(inputs, 36, 'demand')).toEqual(inputs)
  })

  it('scales demand to fill availableHours at full utilization', () => {
    const inputs = {
      ...DEFAULT_INPUTS,
      usedHours: DEFAULT_INPUTS.availableHours,
      availNew: 10,
      tpaNew: 5,
    }
    const resolved = resolveThroughputInputs(inputs, 36, 'hours')
    const sim = simulateArchimedes(resolved, 1)
    const used = sim.utilNow * inputs.availableHours
    expect(used).toBeGreaterThan(inputs.availableHours * 0.95)
    expect(used).toBeLessThanOrEqual(inputs.availableHours * 1.02)
    // Mix preserved
    const ratio = resolved.availNew / (resolved.availNew + resolved.tpaNew)
    expect(ratio).toBeCloseTo(10 / 15, 5)
  })

  it('preserves private:TPA mix while scaling', () => {
    const inputs = {
      ...DEFAULT_INPUTS,
      // Keep existing-patient load low so target hours require positive new demand.
      activeDatabase: 200,
      timeOnExisting: 30,
      usedHours: 120,
      availNew: 20,
      tpaNew: 10,
      tpaEnabled: true,
    }
    const resolved = resolveThroughputInputs(inputs, 36, 'hours')
    expect(resolved.availNew).toBeGreaterThan(0)
    expect(resolved.tpaNew).toBeGreaterThan(0)
    expect(resolved.availNew / resolved.tpaNew).toBeCloseTo(2, 5)
  })

  it('clamps to zero new demand when existing time already exceeds target', () => {
    const inputs = {
      ...DEFAULT_INPUTS,
      usedHours: 10,
      availableHours: 160,
      activeDatabase: 5000,
      timeOnExisting: 240,
      availNew: 25,
      tpaNew: 12,
    }
    const resolved = resolveThroughputInputs(inputs, 36, 'hours')
    expect(resolved.availNew).toBe(0)
    expect(resolved.tpaNew).toBe(0)
  })
})
