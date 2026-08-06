import { afterEach, describe, expect, it, vi } from 'vitest'

describe('getGuestKioskGrantTtlMs', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('defaults to 4 hours', async () => {
    vi.stubEnv('GUEST_KIOSK_GRANT_TTL_MS', '')
    const { getGuestKioskGrantTtlMs } = await import('../../config/env.js')
    expect(getGuestKioskGrantTtlMs()).toBe(4 * 60 * 60 * 1000)
  })

  it('honors a positive override', async () => {
    vi.stubEnv('GUEST_KIOSK_GRANT_TTL_MS', '120000')
    const { getGuestKioskGrantTtlMs } = await import('../../config/env.js')
    expect(getGuestKioskGrantTtlMs()).toBe(120_000)
  })

  it('falls back on invalid values', async () => {
    vi.stubEnv('GUEST_KIOSK_GRANT_TTL_MS', 'nope')
    const { getGuestKioskGrantTtlMs } = await import('../../config/env.js')
    expect(getGuestKioskGrantTtlMs()).toBe(4 * 60 * 60 * 1000)
  })
})
