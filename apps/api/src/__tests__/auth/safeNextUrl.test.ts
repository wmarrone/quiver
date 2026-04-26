import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { getSafeNextUrl } from '../../services/auth/safeNextUrl'

describe('getSafeNextUrl', () => {
  const orig = process.env.AUTH_REDIRECT_HOST_ALLOWLIST

  beforeEach(() => {
    process.env.AUTH_REDIRECT_HOST_ALLOWLIST = 'app.example.com,localhost:3001'
  })

  afterEach(() => {
    if (orig === undefined) {
      delete process.env.AUTH_REDIRECT_HOST_ALLOWLIST
    } else {
      process.env.AUTH_REDIRECT_HOST_ALLOWLIST = orig
    }
  })

  it('uses default path for empty next', () => {
    const u = getSafeNextUrl(undefined, {
      spaBaseUrl: 'https://app.example.com',
      defaultPath: '/dash',
    })
    expect(u).toBe('https://app.example.com/dash')
  })

  it('resolves same-origin relative next', () => {
    const u = getSafeNextUrl('/x', { spaBaseUrl: 'https://app.example.com', defaultPath: '/' })
    expect(u).toBe('https://app.example.com/x')
  })

  it('allows allowlisted host', () => {
    const u = getSafeNextUrl('https://app.example.com/ok', {
      spaBaseUrl: 'https://app.example.com',
      defaultPath: '/',
    })
    expect(u).toBe('https://app.example.com/ok')
  })

  it('rejects disallowed host (fallback to default)', () => {
    const u = getSafeNextUrl('https://evil.com/x', {
      spaBaseUrl: 'https://app.example.com',
      defaultPath: '/home',
    })
    expect(u).toBe('https://app.example.com/home')
  })
})
