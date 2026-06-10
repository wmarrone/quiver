import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import {
  applyVcpEquilibriumProjections,
  applyVcpPlannerEquilibriumProjections,
  computeVcpEquilibriumProjection,
  computeVcpPlannerEquilibriumProjection,
  metricsForPlannerEquilibrium,
  vcpEquilibriumParamsFromMetrics,
} from '../projections.js'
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

describe('vcpEquilibriumParamsFromMetrics', () => {
  it('maps VCP fields to equilibrium params with unit conversion', () => {
    const metrics = readmeExampleMetrics()
    const params = vcpEquilibriumParamsFromMetrics(metrics)

    expect(params).not.toBeNull()
    expect(params!.availableNew).toBe(25)
    expect(params!.capacity).toBe(100)
    expect(params!.timeNew).toBeCloseTo(2)
    expect(params!.timeExisting).toBeCloseTo(1)
    expect(params!.conversionRate).toBeCloseTo(0.3)
    expect(params!.lossRate).toBeCloseTo(0.1)
    expect(params!.rewardNew).toBe(50)
    expect(params!.rewardExisting).toBeCloseTo(20)
  })

  it('returns null when a required field is missing', () => {
    const metrics = readmeExampleMetrics()
    metrics.closeRate.actual = null
    expect(vcpEquilibriumParamsFromMetrics(metrics)).toBeNull()
  })

  it('uses a single time field when only one new-patient time is set', () => {
    const metrics = readmeExampleMetrics()
    metrics.minutesSpentNewNotHelped.actual = null
    const params = vcpEquilibriumParamsFromMetrics(metrics)
    expect(params!.timeNew).toBeCloseTo(2)
  })
})

describe('computeVcpEquilibriumProjection', () => {
  it('produces annual revenue and revenue per hour from README example', () => {
    const projection = computeVcpEquilibriumProjection(readmeExampleMetrics())

    expect(projection).not.toBeNull()
    expect(projection!.monthlyReward).toBeCloseTo(1500)
    expect(projection!.annualRevenue).toBeCloseTo(18000)
    expect(projection!.revenuePerHour).toBeCloseTo(15)
    expect(projection!.regime).toBe('at-or-above-critical')
  })

  it('returns null for incomplete inputs', () => {
    expect(computeVcpEquilibriumProjection(emptyVcpCalculatorMetrics())).toBeNull()
  })
})

describe('applyVcpEquilibriumProjections', () => {
  it('sets projected revenue fields only', () => {
    const metrics = readmeExampleMetrics()
    metrics.revenue.actual = 10000
    metrics.revenue.goal = 20000
    metrics.closeRate.goal = 50

    const result = applyVcpEquilibriumProjections(metrics)

    expect(result.revenue.projected).toBeCloseTo(18000)
    expect(result.revenuePerHour.projected).toBeCloseTo(15)
    expect(result.revenue.actual).toBe(10000)
    expect(result.revenue.goal).toBe(20000)
    expect(result.closeRate.projected).toBeNull()
    expect(result.closeRate.goal).toBe(50)
  })

  it('clears projected revenue when inputs are incomplete', () => {
    const result = applyVcpEquilibriumProjections(emptyVcpCalculatorMetrics())
    expect(result.revenue.projected).toBeNull()
    expect(result.revenuePerHour.projected).toBeNull()
  })
})

/** Planner window totals equivalent to readme monthly example (25/mo, 100 hrs/mo). */
function readmePlannerT12Metrics(): VcpCalculatorMetrics {
  const metrics = readmeExampleMetrics()
  metrics.availableNewPatientCount.actual = 300
  metrics.hoursAvailable.actual = 1200
  return metrics
}

describe('metricsForPlannerEquilibrium', () => {
  it('normalizes window-sum hours and AV NEW to monthly rates', () => {
    const normalized = metricsForPlannerEquilibrium(readmePlannerT12Metrics(), 'T12')
    expect(normalized.hoursAvailable.actual).toBe(100)
    expect(normalized.availableNewPatientCount.actual).toBe(25)
  })
})

describe('applyVcpPlannerEquilibriumProjections', () => {
  it('projects T12 window revenue and leaves display actuals as window sums', () => {
    const metrics = readmePlannerT12Metrics()

    const result = applyVcpPlannerEquilibriumProjections(metrics, 'T12')
    expect(result.hoursAvailable.actual).toBe(1200)
    expect(result.availableNewPatientCount.actual).toBe(300)
    expect(result.revenue.projected).toBeCloseTo(18000)
    expect(result.revenuePerHour.projected).toBeCloseTo(15)
  })

  it('projects T3 window revenue at one quarter of T12 for proportional inputs', () => {
    const metrics = readmeExampleMetrics()
    metrics.availableNewPatientCount.actual = 75
    metrics.hoursAvailable.actual = 300

    const projection = computeVcpPlannerEquilibriumProjection(metrics, 'T3')
    expect(projection).not.toBeNull()
    expect(projection!.monthlyReward).toBeCloseTo(1500)
    expect(projection!.windowRevenue).toBeCloseTo(4500)
    expect(projection!.windowMonths).toBe(3)
    expect(projection!.revenuePerHour).toBeCloseTo(15)

    const result = applyVcpPlannerEquilibriumProjections(metrics, 'T3')
    expect(result.revenue.projected).toBeCloseTo(4500)
  })
})
