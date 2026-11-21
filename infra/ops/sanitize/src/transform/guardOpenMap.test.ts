import { describe, expect, it } from 'vitest'
import { guardOpenMap, openMapStringOk } from './guardOpenMap.js'

describe('open_map_scalars_or_short_codes (Appendix A.6)', () => {
  it('keeps numbers, booleans, and short codes, and nulls everything else', () => {
    expect(guardOpenMap({ a: 1, b: 'AB_12', c: 'long text with spaces', d: { x: 1 } })).toEqual({
      a: 1,
      b: 'AB_12',
      c: null,
      d: null,
    })
    expect(guardOpenMap({ a: 'AB_12', b: 'ID123456', c: 'x12345y' })).toEqual({
      a: 'AB_12',
      b: null,
      c: 'x12345y',
    })
  })

  it('rejects a six-digit run even when the short-code pattern matches', () => {
    expect(openMapStringOk('AB_12')).toBe(true)
    expect(openMapStringOk('ID123456')).toBe(false)
    expect(openMapStringOk('a'.repeat(33))).toBe(false)
    expect(openMapStringOk('a'.repeat(32))).toBe(true)
    expect(openMapStringOk('')).toBe(false)
    expect(openMapStringOk('12-345')).toBe(true)
    expect(guardOpenMap({ n: 0, ok: false, bad: Number.NaN, list: [1], note: 'a:b.c-d' })).toEqual({
      n: 0,
      ok: false,
      bad: null,
      list: null,
      note: 'a:b.c-d',
    })
    expect(guardOpenMap(null)).toBeNull()
    expect(guardOpenMap([1])).toBeNull()
    expect(guardOpenMap(true)).toBe(true)
    expect(guardOpenMap('AB_12')).toBe('AB_12')
    expect(guardOpenMap('long text with spaces')).toBeNull()
  })
})
