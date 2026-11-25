import { describe, expect, it } from 'vitest'
import { compactJson, sameJson } from './jsonSame.js'

describe('sameJson', () => {
  it('compacts whitespace outside strings only', () => {
    expect(compactJson('{"a": [1, 2], "b c": "x, y: \\" z"}')).toBe(
      '{"a":[1,2],"b c":"x, y: \\" z"}',
    )
    expect(compactJson('{\n\t"a" :\r 1 }')).toBe('{"a":1}')
  })

  it('is true for an unchanged document and false for any change', () => {
    const stored = '{"a": [1, 2], "b": "text"}'
    expect(sameJson(stored, { a: [1, 2], b: 'text' })).toBe(true)
    expect(sameJson(Buffer.from(stored), { a: [1, 2], b: 'text' })).toBe(true)
    expect(sameJson(stored, { a: [1, 3], b: 'text' })).toBe(false)
    expect(sameJson(stored, { b: 'text', a: [1, 2] })).toBe(false)
  })

  it('is false when JavaScript would rewrite a number, so the old write still happens', () => {
    expect(sameJson('{"a": 1.0}', { a: 1 })).toBe(false)
    expect(sameJson('{"a": 12345678901234567890}', { a: 12345678901234567000 })).toBe(false)
  })

  it('is false for a value that is not text', () => {
    expect(sameJson(null, {})).toBe(false)
    expect(sameJson(5, 5)).toBe(false)
  })
})
