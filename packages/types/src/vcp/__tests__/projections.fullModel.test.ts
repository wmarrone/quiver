import { describe, expect, it } from 'vitest'
import { emptyVcpCalculatorMetrics } from '../helpers.js'
import { computeVcpFullModelProjection, vcpFullModelParamsFromMetrics } from '../projections.js'
import { VCP_EQUILIBRIUM_SAMPLE_ACTUALS } from '../sampleData.js'
import type { VcpCalculatorMetrics } from '../metrics.js'

function sampleMetrics(): VcpCalculatorMetrics {
  const metrics = emptyVcpCalculatorMetrics()
  for (const [field, value] of Object.entries(VCP_EQUILIBRIUM_SAMPLE_ACTUALS)) {
    metrics[field as keyof typeof VCP_EQUILIBRIUM_SAMPLE_ACTUALS] = {
      ...metrics[field as keyof typeof VCP_EQUILIBRIUM_SAMPLE_ACTUALS],
      actual: value,
    }
  }
  return metrics
}

describe('vcpFullModelParamsFromMetrics', () => {
  it('maps VCP fields to full-model params with separate new-patient times', () => {
    const params = vcpFullModelParamsFromMetrics(sampleMetrics())

    expect(params).not.toBeNull()
    expect(params!.timeNewHelped).toBeCloseTo(105 / 60)
    expect(params!.timeNewNotHelped).toBeCloseTo(45 / 60)
    expect(params!.timeExisting).toBeCloseTo(45 / 60)
    expect(params!.conversionRate).toBeCloseTo(0.38)
    expect(params!.lossRate).toBeCloseTo(0.03)
    expect(params!.repurchaseRate).toBeCloseTo(0.05)
    expect(params!.applySurvivalToRepurchase).toBe(true)
  })

  it('returns null when a required field is missing', () => {
    const metrics = sampleMetrics()
    metrics.minutesSpentNewNotHelped.actual = null
    expect(vcpFullModelParamsFromMetrics(metrics)).toBeNull()
  })
})

describe('computeVcpFullModelProjection', () => {
  it('produces rich outputs from sample metrics', () => {
    const projection = computeVcpFullModelProjection(sampleMetrics())

    expect(projection).not.toBeNull()
    expect(projection!.newPatientsSeen).toBeGreaterThan(0)
    expect(projection!.existingPatientsSeen).toBeGreaterThan(0)
    expect(projection!.monthlyRevenue).toBeGreaterThan(0)
    expect(projection!.fractionTimeNew).toBeGreaterThan(0)
    expect(projection!.fractionTimeNew).toBeLessThanOrEqual(1)
    expect(projection!.revenuePerHourNew).toBeGreaterThan(0)
  })

  it('returns null for incomplete inputs', () => {
    expect(computeVcpFullModelProjection(emptyVcpCalculatorMetrics())).toBeNull()
  })
})
