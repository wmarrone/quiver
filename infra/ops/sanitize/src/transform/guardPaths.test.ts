import { describe, expect, it } from 'vitest'
import { guardPathValue, guardPlainPathSegments, pathSegmentOk } from './guardPaths.js'

describe('plain_path_segments (Appendix A.6)', () => {
  it('keeps levelDb and nulls jane doe at that segment', () => {
    expect(guardPlainPathSegments(['levelDb', 'jane doe'])).toEqual(['levelDb', null])
    expect(pathSegmentOk('levelDb')).toBe(true)
    expect(pathSegmentOk('jane doe')).toBe(false)
    expect(guardPathValue('levelDb')).toBe('levelDb')
    expect(guardPathValue('jane doe')).toBeNull()
  })

  it('keeps dotted keys and bracket indexes, and nulls anything else', () => {
    expect(
      guardPlainPathSegments(['ears[0].levelDb', 'nested.fitting', 'ears[0][1].levelDb', '[0]']),
    ).toEqual(['ears[0].levelDb', 'nested.fitting', 'ears[0][1].levelDb', '[0]'])
    expect(guardPlainPathSegments(['a.jane doe', 'bad-key', 'a..b', 1])).toEqual([
      null,
      null,
      null,
      null,
    ])
    expect(guardPlainPathSegments('levelDb')).toBe('levelDb')
    expect(guardPlainPathSegments(null)).toBeNull()
    expect(guardPlainPathSegments({ levelDb: 1 })).toBeNull()
    expect(guardPathValue(12)).toBeNull()
  })
})
