import { describe, expect, it } from 'vitest'
import {
  classifyDatetime,
  classifyDob,
  classifyJsonLeaf,
  dateText,
  readIsoDate,
} from './classify.js'
import { REASON_CODES, reasonDescription } from './reasons.js'

describe('bad value classification', () => {
  it('keeps a readable date and blanks the card examples', () => {
    expect(classifyDob(null)).toBeNull()
    expect(classifyDob('1980-05-02')).toBeNull()
    expect(classifyDob('0000-00-00')).toBe('dob_unreadable')
    expect(classifyDob('1980-00-00')).toBe('dob_unreadable')
    expect(classifyDob('1980-05-00')).toBe('dob_unreadable')
    expect(classifyDob('1980-02-30')).toBe('dob_unreadable')
    expect(classifyDob('1980-05-02T00:00:00')).toBe('dob_unreadable')
    expect(classifyDob('March 20, 1936')).toBe('dob_unreadable')
    expect(classifyDob('0050-06-15')).toBe('dob_year_out_of_range')
    expect(classifyDob('0001-01-01')).toBe('dob_year_out_of_range')
    expect(readIsoDate('0050-06-15')?.year).toBe(50)
  })

  it('blanks an unreadable date or time and a non-text json leaf', () => {
    expect(classifyDatetime(null)).toBeNull()
    expect(classifyDatetime(new Date('2020-01-02T00:00:00Z'))).toBeNull()
    expect(classifyDatetime(new Date(Number.NaN))).toBe('datetime_unreadable')
    expect(classifyDatetime('not-a-time')).toBe('datetime_unreadable')
    expect(classifyDatetime(42)).toBe('datetime_unreadable')
    expect(classifyDatetime('')).toBe('datetime_unreadable')
    expect(classifyDatetime('2020-01-02 03:04:05')).toBeNull()
    expect(classifyDatetime('2020-01-02 03:04:05.123456')).toBeNull()
    expect(classifyDatetime('2020-01-01 99:99:99')).toBe('datetime_unreadable')
    expect(classifyDatetime('2020-01-01 24:00:00')).toBe('datetime_unreadable')
    expect(classifyJsonLeaf(null)).toBeNull()
    expect(classifyJsonLeaf('kept')).toBeNull()
    expect(classifyJsonLeaf(99)).toBe('json_value_unreadable')
    class UnreadableDate extends Date {
      override toISOString(): string {
        throw new RangeError('Invalid time value')
      }
    }
    expect(dateText(new UnreadableDate('2020-01-02T00:00:00Z'))).toBeNull()
    expect(dateText(new Date('2020-01-02T00:00:00Z'))).toBe('2020-01-02')
    for (const code of REASON_CODES) expect(reasonDescription(code).length).toBeGreaterThan(10)
  })
})
