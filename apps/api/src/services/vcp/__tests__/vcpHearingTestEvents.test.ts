import { describe, expect, it } from 'vitest'
import { REPURCHASE_LOOKBACK_YEARS, subtractUtcYears } from '../vcpHearingTestEvents.js'

describe('subtractUtcYears', () => {
  it('subtracts calendar years in UTC', () => {
    const testAt = new Date('2026-05-15T14:30:00.000Z')
    expect(subtractUtcYears(testAt, REPURCHASE_LOOKBACK_YEARS).toISOString()).toBe(
      '2022-05-15T00:00:00.000Z',
    )
  })
})
