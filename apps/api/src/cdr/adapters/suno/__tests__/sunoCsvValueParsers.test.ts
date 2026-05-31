import { describe, expect, it } from 'vitest'
import { parseSunoCsvDateToIso, parseSunoCsvDateToUtcDate } from '../sunoCsvValueParsers'

describe('sunoCsvValueParsers dates', () => {
  it('parses MM/DD/YYYY', () => {
    expect(parseSunoCsvDateToIso('02/17/2025')).toBe('2025-02-17')
  })

  it('parses ISO YYYY-MM-DD from grouped invoice payload', () => {
    expect(parseSunoCsvDateToIso('2025-02-17')).toBe('2025-02-17')
    expect(parseSunoCsvDateToUtcDate('2025-02-17')?.toISOString()).toBe('2025-02-17T00:00:00.000Z')
  })
})
