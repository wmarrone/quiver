import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import { computeVcpEquilibriumProjection } from '../projections.js'
import { computeVcpEquilibriumTrace } from '../equilibriumTrace.js'
import { vcpEquilibriumParamsFromMetrics } from '../projections.js'
import type { VcpCalculatorMetrics } from '../metrics.js'

/** README example: monthly R* ≈ 1500 → annual 18,000, revenue/hour $15 */
function readmeExampleMetrics(): VcpCalculatorMetrics {
  const metrics = emptyVcpCalculatorMetrics()
  metrics.availableNewPatientCount.actual = 25
  metrics.hoursAvailable.actual = 100
  metrics.minutesSpentNewHelped.actual = 120 // 2 hours
  metrics.minutesSpentNewNotHelped.actual = 120
  metrics.minutesSpentExisting.actual = 60 // 1 hour
  metrics.closeRate.actual = 30
  metrics.activeDatabaseDeclineRate.actual = 10
  metrics.averageTransactionPrice.actual = 50
  metrics.repurchaseRate.actual = 40 // r_E = 0.4 * 50 = 20
  return metrics
}

describe('computeVcpEquilibriumTrace', () => {
  it('returns ok status with full trace for README example', () => {
    const metrics = readmeExampleMetrics()
    const trace = computeVcpEquilibriumTrace(metrics)
    const projection = computeVcpEquilibriumProjection(metrics)
    const params = vcpEquilibriumParamsFromMetrics(metrics)

    expect(trace.status).toBe('ok')
    expect(trace.rawInputs).toHaveLength(9)
    expect(trace.engineParams).toEqual(params)
    expect(trace.engineResult).not.toBeNull()
    expect(trace.engineResult!.reward).toBeCloseTo(1500)
    expect(trace.engineResult!.regime).toBe('at-or-above-critical')
    expect(trace.projection).toEqual(projection)
    expect(trace.mappingSteps.length).toBeGreaterThan(0)
    expect(trace.engineSteps.length).toBeGreaterThan(0)
    expect(trace.projectionSteps.length).toBeGreaterThan(0)
  })

  it('includes critical threshold and R* in engine steps', () => {
    const trace = computeVcpEquilibriumTrace(readmeExampleMetrics())

    expect(trace.engineSteps.some((step) => step.label.includes('Critical threshold'))).toBe(true)
    expect(trace.engineSteps.some((step) => step.label.includes('Monthly equilibrium'))).toBe(true)
    expect(
      trace.engineSteps.some((step) => step.value === 'capacity-bound (at-or-above-critical)'),
    ).toBe(true)
  })

  it('returns missing-inputs when required fields are absent', () => {
    const trace = computeVcpEquilibriumTrace(emptyVcpCalculatorMetrics())

    expect(trace.status).toBe('missing-inputs')
    expect(trace.missingFields?.length).toBe(9)
    expect(trace.engineParams).toBeNull()
    expect(trace.projection).toBeNull()
  })

  it('returns invalid when rates are out of range', () => {
    const metrics = readmeExampleMetrics()
    metrics.closeRate.actual = 150
    const trace = computeVcpEquilibriumTrace(metrics)

    expect(trace.status).toBe('invalid')
    expect(trace.errorMessage).toContain('0–100%')
  })
})
