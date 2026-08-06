import { describe, expect, it } from 'vitest'
import { nextRefreshDelayMs } from '@/lib/sessionKeepAlive'

describe('nextRefreshDelayMs', () => {
  it('schedules at 75% of the claimed lifetime', () => {
    expect(nextRefreshDelayMs(3600)).toBe(2_700_000)
  })

  it('clamps very short lifetimes to 30s', () => {
    expect(nextRefreshDelayMs(1)).toBe(30_000)
  })

  it('clamps very long lifetimes to 50m', () => {
    expect(nextRefreshDelayMs(24 * 60 * 60)).toBe(50 * 60_000)
  })
})
