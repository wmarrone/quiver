import { describe, expect, it } from 'vitest'
import { computeCompletedRatePercent } from '../vcpPlannerPatientOpportunityActuals.js'

describe('computeCompletedRatePercent', () => {
  it('returns null when scheduled count is zero', () => {
    expect(computeCompletedRatePercent(5, 0)).toBeNull()
  })

  it('computes percentage with two decimal places', () => {
    expect(computeCompletedRatePercent(50, 55)).toBe(90.91)
  })

  it('does not exceed 100 when all scheduled patients completed', () => {
    expect(computeCompletedRatePercent(10, 10)).toBe(100)
  })
})
