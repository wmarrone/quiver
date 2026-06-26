import { describe, expect, it } from 'vitest'
import { computeFullModel } from '../fullModel.js'
import { computeTrajectory, type TrajectoryParams } from '../trajectory.js'

function pdfTrajectoryParams(overrides?: Partial<TrajectoryParams>): TrajectoryParams {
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
    existingPopulation: 0,
    periods: 12,
    applySurvivalToRepurchase: true,
    ...overrides,
  }
}

describe('computeTrajectory', () => {
  it('stays flat at full-model monthly revenue when seeded at equilibrium book', () => {
    const params = pdfTrajectoryParams()
    const steady = computeFullModel(params)
    const result = computeTrajectory({
      ...params,
      existingPopulation: steady.existingPatientsSeen,
    })

    expect(result.points).toHaveLength(12)
    for (const point of result.points) {
      expect(point.totalRevenue).toBeCloseTo(steady.monthlyRevenue, 0)
      expect(point.existingCount).toBeCloseTo(steady.existingPatientsSeen, 0)
    }
  })

  it('builds the book upward from seed 0 toward equilibrium', () => {
    const params = pdfTrajectoryParams({ existingPopulation: 0 })
    const steady = computeFullModel(params)
    const result = computeTrajectory(params)

    const books = result.points.map((p) => p.existingCount)
    for (let i = 1; i < books.length; i++) {
      expect(books[i]!).toBeGreaterThanOrEqual(books[i - 1]!)
    }

    const lastStartBook = result.points.at(-1)!.existingCount
    expect(lastStartBook).toBeLessThan(steady.existingPatientsSeen)
    expect(lastStartBook).toBeGreaterThan(0)
  })

  it('forces zero new patients when existing book consumes all capacity', () => {
    const params = pdfTrajectoryParams({
      existingPopulation: 10_000,
      periods: 1,
    })
    const result = computeTrajectory(params)

    expect(result.points[0]!.newSeen).toBe(0)
    expect(result.points[0]!.newRevenue).toBe(0)
    expect(result.points[0]!.timeExisting).toBeGreaterThan(params.capacity)
  })

  it('throws when loss rate is zero', () => {
    expect(() => computeTrajectory(pdfTrajectoryParams({ lossRate: 0 }))).toThrow(/lossRate/)
  })

  it('returns 12 points by default and shares regime with full model', () => {
    const params = pdfTrajectoryParams()
    const steady = computeFullModel(params)
    const result = computeTrajectory(params)

    expect(result.points).toHaveLength(12)
    expect(result.regime).toBe(steady.regime)
    expect(result.criticalAvailableNew).toBeCloseTo(steady.criticalAvailableNew, 4)
  })
})
