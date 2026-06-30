import { describe, expect, it } from 'vitest'
import {
  generateAccessToken,
  hashAccessToken,
  phoneLastFour,
} from '../../services/guest/tokenUtils'

describe('guest tokenUtils', () => {
  it('hashes tokens deterministically', () => {
    const raw = 'test-token-value'
    expect(hashAccessToken(raw)).toHaveLength(64)
    expect(hashAccessToken(raw)).toBe(hashAccessToken(raw))
  })

  it('generates unique access tokens', () => {
    const a = generateAccessToken()
    const b = generateAccessToken()
    expect(a).not.toBe(b)
    expect(a.length).toBeGreaterThan(20)
  })

  it('extracts phone last four', () => {
    expect(phoneLastFour('(555) 123-4567')).toBe('4567')
    expect(phoneLastFour('12')).toBeNull()
  })
})
