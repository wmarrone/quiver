import { describe, expect, it } from 'vitest'
import { sessionCookieConfig } from '../../app'

describe('session cookies', () => {
  it('exposes required attributes', () => {
    expect(sessionCookieConfig.httpOnly).toBe(true)
    expect(sessionCookieConfig.sameSite).toBe('lax')
    expect(sessionCookieConfig.path).toBe('/')
    expect(sessionCookieConfig.secure).toBe(true)
  })
})
