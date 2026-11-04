import { describe, expect, it } from 'vitest'
import { isUsCountry } from './usCountry.js'

describe('US country predicate (D10)', () => {
  it('treats null as US and accepts US, USA, and UNITED STATES', () => {
    expect(isUsCountry(null)).toBe(true)
    expect(isUsCountry(undefined)).toBe(true)
    expect(isUsCountry('US')).toBe(true)
    expect(isUsCountry(' usa ')).toBe(true)
    expect(isUsCountry('United States')).toBe(true)
  })

  it('rejects every other country, including a blank', () => {
    expect(isUsCountry('Canada')).toBe(false)
    expect(isUsCountry('')).toBe(false)
    expect(isUsCountry('U.S.')).toBe(false)
  })
})
