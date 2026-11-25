import { describe, expect, it } from 'vitest'
import { storedBoolean } from '../storedBoolean'

describe('storedBoolean', () => {
  it('keeps null and treats 1 as true', () => {
    expect(storedBoolean(null)).toBeNull()
    expect(storedBoolean(undefined)).toBeNull()
    expect(storedBoolean(1)).toBe(true)
    expect(storedBoolean(true)).toBe(true)
    expect(storedBoolean(0)).toBe(false)
    expect(storedBoolean(false)).toBe(false)
    expect(storedBoolean(2)).toBe(false)
  })
})
