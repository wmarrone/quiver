import { describe, expect, it } from 'vitest'
import { resolveSessionExpiry } from '../../session/typeOrmSessionStore'

describe('resolveSessionExpiry', () => {
  it('uses cookie.expires when present', () => {
    const expires = new Date('2030-01-01T00:00:00.000Z')
    const got = resolveSessionExpiry({
      cookie: { expires, originalMaxAge: 60_000 },
    } as never)
    expect(got.toISOString()).toBe(expires.toISOString())
  })

  it('preferMaxAge advances from now using maxAge (rolling touch)', () => {
    const before = Date.now()
    const got = resolveSessionExpiry(
      {
        cookie: {
          expires: new Date('2020-01-01T00:00:00.000Z'),
          maxAge: 60_000,
          originalMaxAge: 60_000,
        },
      } as never,
      { preferMaxAge: true },
    )
    const after = Date.now()
    expect(got.getTime()).toBeGreaterThanOrEqual(before + 60_000)
    expect(got.getTime()).toBeLessThanOrEqual(after + 60_000)
  })
})
