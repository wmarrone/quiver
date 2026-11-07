import { describe, expect, it } from 'vitest'
import { completedYears, generalizeDob } from './generalizeDob.js'

describe('generalizeDob (QVR-19-AC15, QVR-19-AC16)', () => {
  it('shifts to day 01 and then caps a completed age of 90', () => {
    expect(generalizeDob('1936-03-20', '2026-03-15')).toBe('1936-01-01')
    expect(generalizeDob('1936-04-10', '2026-03-15')).toBe('1936-04-01')
    expect(generalizeDob('1936-01-15', '2026-03-15')).toBe('1936-01-01')
    expect(generalizeDob('1940-06-02', '2026-03-15')).toBe('1940-06-01')
    expect(generalizeDob(' 1940-06-02 ', '2026-03-15')).toBe('1940-06-01')
    expect(generalizeDob('2010-08-19', '2026-03-15')).toBe('2010-08-01')
    expect(generalizeDob('2020-02-29', '2026-03-15')).toBe('2020-02-01')
    expect(generalizeDob(null, '2026-03-15')).toBeNull()
  })

  it('caps an exact 90th birthday after the shift (as-of 2026-03-01)', () => {
    expect(generalizeDob('1936-03-01', '2026-03-01')).toBe('1936-01-01')
    expect(completedYears('1936-03-01', '2026-03-01')).toBe(90)
    expect(completedYears('1936-03-20', '2026-03-15')).toBe(89)
    expect(completedYears('1936-03-15', '2026-03-15')).toBe(90)
    expect(completedYears('1936-04-01', '2026-03-15')).toBe(89)
    expect(completedYears('1936-03-01', '2026-03-15')).toBe(90)
  })

  it('rejects a value that is not a calendar date', () => {
    expect(generalizeDob('March 20, 1936', '2026-03-15')).toBeNull()
    expect(generalizeDob('2021-02-29', '2026-03-15')).toBeNull()
    expect(generalizeDob('0050-06-15', '2026-03-15')).toBeNull()
    expect(generalizeDob('0000-00-00', '2026-03-15')).toBeNull()
    expect(() => generalizeDob('1936-03-20', '2026-02-31')).toThrow(/calendar date/)
  })
})
