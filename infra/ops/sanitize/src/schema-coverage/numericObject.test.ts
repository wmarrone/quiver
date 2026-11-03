import { describe, expect, it } from 'vitest'
import { checkNumericObject, finiteNumberOrArray, valueAtColumnPath } from './numericObject.js'

describe('numeric object values', () => {
  it('accepts finite numbers and number arrays and rejects everything else', () => {
    expect(finiteNumberOrArray(0)).toBe(true)
    expect(finiteNumberOrArray(0.5)).toBe(true)
    expect(finiteNumberOrArray([1, 0])).toBe(true)
    expect(finiteNumberOrArray([])).toBe(true)
    expect(finiteNumberOrArray(Number.NaN)).toBe(false)
    expect(finiteNumberOrArray(Number.POSITIVE_INFINITY)).toBe(false)
    expect(finiteNumberOrArray('not-a-count')).toBe(false)
    expect(finiteNumberOrArray(true)).toBe(false)
    expect(finiteNumberOrArray(null)).toBe(false)
    expect(finiteNumberOrArray({ n: 1 })).toBe(false)
    expect(finiteNumberOrArray([1, 'mixed'])).toBe(false)
    const covered = new Set(['monthKeys'])
    expect(() =>
      checkNumericObject(
        { freshKey: 4, series: [1, 0], monthKeys: ['2026-1'] },
        'snap',
        'primitives',
        (key) => covered.has(key),
      ),
    ).not.toThrow()
    expect(() => checkNumericObject([1], 'snap', 'primitives', () => false)).toThrow(
      'numeric object expected snap.primitives',
    )
    const dropped = { label: 'not-a-count', n: 1 }
    const droppedKeys: string[] = []
    checkNumericObject(
      dropped,
      'snap',
      'primitives',
      () => false,
      (key) => droppedKeys.push(key),
    )
    expect(droppedKeys).toEqual(['label'])
    expect(dropped).toEqual({ n: 1 })
    expect(JSON.stringify(dropped)).not.toContain('not-a-count')
  })

  it('reads a nested object and misses a path the document cannot hold', () => {
    const doc = { bag: { n: 1 }, side: 'kept-label' }
    expect(valueAtColumnPath(doc, 'doc', 'doc')).toBe(doc)
    expect(valueAtColumnPath(doc, 'doc', 'doc.bag')).toEqual({ n: 1 })
    expect(valueAtColumnPath(doc, 'doc', 'other.bag')).toBeUndefined()
    expect(valueAtColumnPath(doc, 'doc', 'doc.missing')).toBeUndefined()
    expect(valueAtColumnPath(doc, 'doc', 'doc.side.n')).toBeUndefined()
    expect(valueAtColumnPath('kept-label', 'doc', 'doc.bag')).toBeUndefined()
  })
})
