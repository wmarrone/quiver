import { describe, expect, it } from 'vitest'
import { computeRevenuePerHourActual } from '../vcpPlannerRevenuePerHourActuals'

describe('computeRevenuePerHourActual', () => {
  it('rounds revenue divided by available hours', () => {
    expect(computeRevenuePerHourActual(250_000, 480)).toBe(521)
  })

  it('returns null when hours are zero', () => {
    expect(computeRevenuePerHourActual(250_000, 0)).toBeNull()
  })

  it('returns null when hours are negative', () => {
    expect(computeRevenuePerHourActual(250_000, -1)).toBeNull()
  })
})
