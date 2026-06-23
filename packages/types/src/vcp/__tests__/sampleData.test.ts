import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import { computeVcpEquilibriumProjection } from '../projections.js'
import {
  applyVcpEquilibriumSampleActuals,
  vcpEquilibriumSampleMetrics,
  VCP_EQUILIBRIUM_SAMPLE_ACTUALS,
} from '../sampleData.js'

describe('vcpEquilibriumSampleMetrics', () => {
  it('sets all equilibrium-required actual values', () => {
    const metrics = vcpEquilibriumSampleMetrics()

    for (const [field, value] of Object.entries(VCP_EQUILIBRIUM_SAMPLE_ACTUALS)) {
      expect(metrics[field as keyof typeof VCP_EQUILIBRIUM_SAMPLE_ACTUALS].actual).toBe(value)
    }
  })

  it('produces a valid capacity-bound equilibrium projection', () => {
    const projection = computeVcpEquilibriumProjection(vcpEquilibriumSampleMetrics())

    expect(projection).not.toBeNull()
    expect(projection!.regime).toBe('at-or-above-critical')
    expect(projection!.monthlyReward).toBeGreaterThan(0)
    expect(projection!.annualRevenue).toBeCloseTo(projection!.monthlyReward * 12)
    expect(projection!.revenuePerHour).toBeGreaterThan(0)
    expect(projection!.criticalAvailableNew).toBeLessThan(
      VCP_EQUILIBRIUM_SAMPLE_ACTUALS.availableNewPatientCount,
    )
  })
})

describe('applyVcpEquilibriumSampleActuals', () => {
  it('merges sample actuals while preserving goals', () => {
    const metrics = emptyVcpCalculatorMetrics()
    metrics.closeRate.goal = 50

    const result = applyVcpEquilibriumSampleActuals(metrics)

    expect(result.closeRate.actual).toBe(38)
    expect(result.closeRate.goal).toBe(50)
    expect(result.closeRate.potential).toBeNull()
  })
})
