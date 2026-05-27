import { describe, expect, it } from 'vitest'
import {
  computeAppointmentHarvestWindows,
  computeAppointmentRangeWindows,
  validateAppointmentRangeFromMoment,
} from '../appointmentHarvestWindows'

const MS_PER_DAY = 24 * 60 * 60 * 1000

describe('computeAppointmentHarvestWindows', () => {
  const now = new Date('2026-05-27T12:00:00.000Z')
  const epoch = new Date(now.getTime() - 5 * 365.25 * MS_PER_DAY)

  it('first-ever run produces one 180d forward window', () => {
    const plan = computeAppointmentHarvestWindows({
      current: undefined,
      now,
      earliestBackfillEpoch: epoch,
    })
    expect(plan.windows).toHaveLength(1)
    expect(plan.windows[0]?.phase).toBe('forward')
    const expectedFrom = new Date(now.getTime() - 180 * MS_PER_DAY)
    expect(plan.windows[0]?.fromMoment.toISOString()).toBe(expectedFrom.toISOString())
    expect(plan.windows[0]?.toMoment.toISOString()).toBe(now.toISOString())
    expect(plan.nextStateAfterAllSuccess.forwardThroughMoment).toBe(now.toISOString())
    expect(plan.nextStateAfterAllSuccess.backfillFromMoment).toBe(expectedFrom.toISOString())
  })

  it('steady-state run produces forward overlap plus backward chunk', () => {
    const forwardThrough = new Date(now.getTime() - 60 * 60 * 1000)
    const backfillFrom = new Date(now.getTime() - 180 * MS_PER_DAY)
    const plan = computeAppointmentHarvestWindows({
      current: {
        forwardThroughMoment: forwardThrough.toISOString(),
        backfillFromMoment: backfillFrom.toISOString(),
        backfillCompletedAt: null,
      },
      now,
      earliestBackfillEpoch: epoch,
    })
    expect(plan.windows.length).toBeGreaterThanOrEqual(2)
    expect(plan.windows[0]?.phase).toBe('forward')
    expect(plan.windows[1]?.phase).toBe('backward')
  })

  it('skips backward window when backfill already at epoch', () => {
    const plan = computeAppointmentHarvestWindows({
      current: {
        forwardThroughMoment: new Date(now.getTime() - 3600 * 1000).toISOString(),
        backfillFromMoment: epoch.toISOString(),
        backfillCompletedAt: null,
      },
      now,
      earliestBackfillEpoch: epoch,
    })
    expect(plan.windows.every((w) => w.phase === 'forward')).toBe(true)
    expect(plan.nextStateAfterAllSuccess.backfillCompletedAt).toBe(now.toISOString())
  })

  it('nextState backfillFromMoment is earliest window touched', () => {
    const forwardThrough = new Date(now.getTime() - 3600 * 1000)
    const backfillFrom = new Date(now.getTime() - 200 * MS_PER_DAY)
    const plan = computeAppointmentHarvestWindows({
      current: {
        forwardThroughMoment: forwardThrough.toISOString(),
        backfillFromMoment: backfillFrom.toISOString(),
        backfillCompletedAt: null,
      },
      now,
      earliestBackfillEpoch: epoch,
    })
    const earliest = plan.windows.reduce(
      (min, w) => (w.fromMoment.getTime() < min.getTime() ? w.fromMoment : min),
      plan.windows[0]!.fromMoment,
    )
    expect(plan.nextStateAfterAllSuccess.backfillFromMoment).toBe(earliest.toISOString())
  })

  it('second run after first-ever run produces forward overlap and backward chunk', () => {
    const firstRunEnd = new Date('2026-05-27T12:00:00.000Z')
    const fromFirstRun = new Date(firstRunEnd.getTime() - 180 * MS_PER_DAY)
    const secondRunNow = new Date(firstRunEnd.getTime() + 3600 * 1000)
    const plan = computeAppointmentHarvestWindows({
      current: {
        forwardThroughMoment: firstRunEnd.toISOString(),
        backfillFromMoment: fromFirstRun.toISOString(),
        backfillCompletedAt: null,
      },
      now: secondRunNow,
      earliestBackfillEpoch: epoch,
    })
    expect(plan.windows.length).toBeGreaterThanOrEqual(2)
    expect(plan.windows[0]?.phase).toBe('forward')
    expect(plan.windows[1]?.phase).toBe('backward')
    const backwardFrom = plan.windows[1]!.fromMoment
    expect(backwardFrom.getTime()).toBeLessThan(fromFirstRun.getTime())
  })
})

describe('computeAppointmentRangeWindows', () => {
  const now = new Date('2026-05-27T12:00:00.000Z')

  it('splits a long range into 180-day chunks ending at toMoment', () => {
    const from = new Date('2024-09-01T00:00:00.000Z')
    const windows = computeAppointmentRangeWindows({ fromMoment: from, toMoment: now })
    expect(windows.length).toBeGreaterThan(1)
    expect(windows.every((w) => w.phase === 'range')).toBe(true)
    expect(windows[0]?.fromMoment.toISOString()).toBe(from.toISOString())
    expect(windows.at(-1)?.toMoment.toISOString()).toBe(now.toISOString())
    for (const window of windows) {
      const spanDays =
        (window.toMoment.getTime() - window.fromMoment.getTime()) / (24 * 60 * 60 * 1000)
      expect(spanDays).toBeLessThanOrEqual(180)
      expect(spanDays).toBeGreaterThan(0)
    }
  })

  it('returns one window for a short range', () => {
    const from = new Date(now.getTime() - 30 * MS_PER_DAY)
    const windows = computeAppointmentRangeWindows({ fromMoment: from, toMoment: now })
    expect(windows).toHaveLength(1)
    expect(windows[0]?.fromMoment.toISOString()).toBe(from.toISOString())
    expect(windows[0]?.toMoment.toISOString()).toBe(now.toISOString())
  })

  it('returns empty when from equals to', () => {
    expect(computeAppointmentRangeWindows({ fromMoment: now, toMoment: now })).toEqual([])
  })
})

describe('validateAppointmentRangeFromMoment', () => {
  const now = new Date('2026-05-27T12:00:00.000Z')

  it('rejects dates more than 10 years ago', () => {
    const tooOld = new Date(now.getTime() - 11 * 365.25 * MS_PER_DAY)
    expect(validateAppointmentRangeFromMoment(tooOld, now)).toMatch(/10 years/)
  })

  it('rejects future dates', () => {
    const future = new Date(now.getTime() + MS_PER_DAY)
    expect(validateAppointmentRangeFromMoment(future, now)).toMatch(/future/)
  })

  it('accepts a valid date', () => {
    const from = new Date('2024-09-01T00:00:00.000Z')
    expect(validateAppointmentRangeFromMoment(from, now)).toBeNull()
  })
})
