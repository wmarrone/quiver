import { describe, expect, it } from 'vitest'
import { criticalAvailableNew, equilibriumReward } from '../equilibriumReward.js'

const baseParams = {
  capacity: 100,
  timeNew: 2,
  timeExisting: 1,
  conversionRate: 0.3,
  lossRate: 0.1,
  rewardNew: 50,
  rewardExisting: 20,
} as const

describe('criticalAvailableNew', () => {
  it('computes ν̃ = (ρ_E · κ) / (ρ_E · τ_N + ρ_N · τ_E)', () => {
    const result = criticalAvailableNew(baseParams)
    const expected =
      (baseParams.lossRate * baseParams.capacity) /
      (baseParams.lossRate * baseParams.timeNew +
        baseParams.conversionRate * baseParams.timeExisting)

    expect(result).toBeCloseTo(expected)
    expect(result).toBeCloseTo(20)
  })
})

describe('equilibriumReward', () => {
  it('uses the capacity-bound branch when ν ≥ ν̃', () => {
    const params = { ...baseParams, availableNew: 25 }
    const result = equilibriumReward(params)

    const denominator =
      baseParams.lossRate * baseParams.timeNew + baseParams.conversionRate * baseParams.timeExisting
    const expected =
      (baseParams.conversionRate *
        baseParams.capacity *
        (baseParams.rewardNew * baseParams.lossRate + baseParams.rewardExisting)) /
      denominator

    expect(result.regime).toBe('at-or-above-critical')
    expect(result.reward).toBeCloseTo(expected)
    expect(result.reward).toBeCloseTo(1500)
  })

  it('uses the demand-bound branch when ν < ν̃', () => {
    const params = { ...baseParams, availableNew: 1 }
    const result = equilibriumReward(params)

    const expected =
      baseParams.conversionRate *
      params.availableNew *
      (baseParams.rewardNew + baseParams.rewardExisting / baseParams.lossRate)

    expect(result.regime).toBe('below-critical')
    expect(result.reward).toBeCloseTo(expected)
    expect(result.reward).toBeCloseTo(75)
  })

  it('selects the at-or-above-critical branch exactly at ν = ν̃', () => {
    const nuTilde = criticalAvailableNew(baseParams)
    const result = equilibriumReward({
      ...baseParams,
      availableNew: nuTilde,
    })

    expect(result.regime).toBe('at-or-above-critical')
  })
})
