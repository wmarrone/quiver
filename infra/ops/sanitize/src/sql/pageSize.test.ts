import { describe, expect, it } from 'vitest'
import { DEFAULT_PAGE, sqlPage } from './pageSize.js'

describe('sqlPage', () => {
  it('defaults to the production page and rejects a non-integer', () => {
    expect(sqlPage()).toBe(DEFAULT_PAGE)
    expect(sqlPage(2)).toBe(2)
    expect(() => sqlPage(0)).toThrow(/page size/)
    expect(() => sqlPage(1.5)).toThrow(/page size/)
    expect(() => sqlPage(100_001)).toThrow(/page size/)
  })
})
