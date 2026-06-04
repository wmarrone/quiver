import { describe, expect, it, vi } from 'vitest'
import { parseRetryAfterMs, rateLimitBackoffMs } from '../sunoRetry'

describe('parseRetryAfterMs', () => {
  it('parses Retry-After seconds', () => {
    expect(parseRetryAfterMs({ get: () => '30' })).toBe(30_000)
  })

  it('parses Retry-After HTTP date', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-26T19:00:00.000Z'))
    expect(
      parseRetryAfterMs({
        get: () => 'Wed, 26 May 2026 19:01:00 GMT',
      }),
    ).toBe(60_000)
    vi.useRealTimers()
  })
})

describe('rateLimitBackoffMs', () => {
  it('grows with attempt', () => {
    expect(rateLimitBackoffMs(0)).toBeGreaterThanOrEqual(2000)
    expect(rateLimitBackoffMs(3)).toBeGreaterThan(rateLimitBackoffMs(0))
  })
})
