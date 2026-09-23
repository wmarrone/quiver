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

  it('reads SESSION_COOKIE_SECURE when the cookie is used, not when the module loads', async () => {
    vi.stubEnv('SESSION_COOKIE_SECURE', 'true')
    const { sessionCookieConfig } = await import('../../app.js')
    expect(sessionCookieConfig.secure).toBe(true)
    vi.stubEnv('SESSION_COOKIE_SECURE', 'false')
    expect(sessionCookieConfig.secure).toBe(false)
  })
})
