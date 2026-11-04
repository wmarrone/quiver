import { describe, expect, it } from 'vitest'
import { guardLeaf } from './guardLeaf.js'

describe('guardLeaf', () => {
  it('redacts a date and a number, and rejects an unknown guard', () => {
    expect(guardLeaf('redact_error_line_200', new Date('2026-10-28T15:04:00Z'), null)).toBe(
      '2026-10-28',
    )
    expect(guardLeaf('redact_error_line_200', 12, null)).toBe('12')
    expect(guardLeaf('redact_error_line_200', null, null)).toBeNull()
    expect(() => guardLeaf('not_a_guard', 'x', null)).toThrow(/unknown guard not_a_guard/)
  })

  it('parses a JSON string and turns junk into an empty guard result', () => {
    expect(guardLeaf('errors_summary_counts', '{"a":1}', null)).toEqual({ a: 1 })
    expect(guardLeaf('errors_summary_counts', 'not-json', null)).toBeNull()
  })
})
