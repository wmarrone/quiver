import { afterEach, describe, expect, it, vi } from 'vitest'

describe('session cookies', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('exposes required attributes', async () => {
    vi.stubEnv('SESSION_COOKIE_SECURE', 'true')
    const { sessionCookieConfig } = await import('../../app.js')
    expect(sessionCookieConfig.httpOnly).toBe(true)
    expect(sessionCookieConfig.sameSite).toBe('lax')
    expect(sessionCookieConfig.path).toBe('/')
    expect(sessionCookieConfig.secure).toBe(true)
  })
})
