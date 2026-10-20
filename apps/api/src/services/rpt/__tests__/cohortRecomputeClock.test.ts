import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cohortRecomputeNow,
  instantMs,
  scheduleCohortRenew,
  setCohortRecomputeClockForTests,
  setCohortRenewSchedulerForTests,
} from '../cohortRecomputeClock'

describe('cohortRecomputeClock', () => {
  beforeEach(() => {
    setCohortRecomputeClockForTests(null)
    setCohortRenewSchedulerForTests(null)
  })

  afterEach(() => {
    setCohortRecomputeClockForTests(null)
    setCohortRenewSchedulerForTests(null)
    vi.useRealTimers()
  })

  it('renews on the default interval and stops when the handle is called', () => {
    vi.useFakeTimers()
    const fn = vi.fn()
    const stop = scheduleCohortRenew(fn, 60_000)
    expect(fn).not.toHaveBeenCalled()
    vi.advanceTimersByTime(60_000)
    expect(fn).toHaveBeenCalledOnce()
    stop()
    vi.advanceTimersByTime(60_000)
    expect(fn).toHaveBeenCalledOnce()
  })

  it('reads the wall clock when no test clock is set', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'))
    expect(cohortRecomputeNow()).toBeNull()
    expect(instantMs()).toBe(Date.parse('2026-06-01T12:00:00.000Z'))
  })

  it('reads the injected clock', () => {
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T15:30:00.000Z'))
    expect(cohortRecomputeNow()?.toISOString()).toBe('2026-06-01T15:30:00.000Z')
    expect(instantMs()).toBe(Date.parse('2026-06-01T15:30:00.000Z'))
  })
})
