import { describe, expect, it } from 'vitest'
import { computeTpaUnitPercentActual } from '../vcpPlannerUnitActuals'

describe('computeTpaUnitPercentActual', () => {
  it('returns null when total is zero', () => {
    expect(computeTpaUnitPercentActual(0, 0)).toBeNull()
    expect(computeTpaUnitPercentActual(0, 5)).toBeNull()
  })

  it('computes percentage with one decimal place', () => {
    expect(computeTpaUnitPercentActual(100, 25)).toBe(25)
    expect(computeTpaUnitPercentActual(3, 1)).toBe(33.3)
  })
})
