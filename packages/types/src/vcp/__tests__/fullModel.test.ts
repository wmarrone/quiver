import { describe, expect, it } from 'vitest'
import { computeFullModel, type FullModelParams } from '../fullModel.js'

/** PDF worked example (yearly view, non-binding ν). */
function pdfExampleParams(overrides?: Partial<FullModelParams>): FullModelParams {
  return {
    availableNew: 1600,
    capacity: 1600,
    timeNewHelped: 4,
    timeNewNotHelped: 1.24,
    timeExisting: 2,
    conversionRate: 0.3,
    lossRate: 0.2,
    averageTransactionPrice: 4000,
    repurchaseRate: 0.1,
    applySurvivalToRepurchase: true,
    ...overrides,
  }
}

describe('computeFullModel', () => {
  it('matches PDF patient counts and time split at capacity-bound equilibrium', () => {
    const result = computeFullModel(pdfExampleParams())

    expect(result.regime).toBe('at-or-above-critical')
    expect(result.newPatientsSeen).toBeCloseTo(315.7, 0)
    expect(result.existingPatientsSeen).toBeCloseTo(473.6, 0)
    expect(result.fractionPatientsNew).toBeCloseTo(0.4, 2)
    expect(result.fractionTimeNew).toBeCloseTo(0.408, 2)
    expect(result.criticalAvailableNew).toBeCloseTo(result.newPatientsSeen, 1)
  })

  it('applies (1-d) survival to existing repurchase revenue', () => {
    const result = computeFullModel(pdfExampleParams())

    expect(result.monthlyRevenue).toBeCloseTo(530_386, -1)
    expect(result.annualRevenue).toBeCloseTo(result.monthlyRevenue * 12, 0)
    expect(result.fractionRevenueNew).toBeCloseTo(0.714, 2)
    expect(result.existingRevenue).toBeLessThan(result.existingPatientsSeen * 0.1 * 4000)
  })

  it('omits (1-d) when applySurvivalToRepurchase is false', () => {
    const withSurvival = computeFullModel(pdfExampleParams())
    const withoutSurvival = computeFullModel(pdfExampleParams({ applySurvivalToRepurchase: false }))

    expect(withoutSurvival.monthlyRevenue).toBeGreaterThan(withSurvival.monthlyRevenue)
    expect(withoutSurvival.monthlyRevenue).toBeCloseTo(568_271.5, -1)
    expect(withoutSurvival.fractionRevenueNew).toBeCloseTo(0.666, 2)
  })

  it('computes demand-bound regime when available new is below critical threshold', () => {
    const result = computeFullModel(pdfExampleParams({ availableNew: 50 }))

    expect(result.regime).toBe('below-critical')
    expect(result.newPatientsSeen).toBe(50)
    expect(result.existingPatientsSeen).toBeCloseTo(75, 0)
    expect(result.newPatientsSeen).toBeLessThan(result.criticalAvailableNew)
  })

  it('throws when loss rate is zero', () => {
    expect(() => computeFullModel(pdfExampleParams({ lossRate: 0 }))).toThrow(
      /lossRate must be positive/,
    )
  })

  it('throws when capacity denominator is invalid', () => {
    expect(() => computeFullModel(pdfExampleParams({ conversionRate: 0, lossRate: 0.2 }))).toThrow(
      /conversionRate and lossRate must be positive/,
    )
  })
})
