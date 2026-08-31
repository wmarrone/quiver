import { describe, expect, it } from 'vitest'
import {
  computeNextDueAt,
  effectiveAutoSyncIntervalMinutes,
  isAutoSyncRetestRequired,
  isOrgDueForScheduledHarvest,
  toAutoSyncResponse,
  type AutoSyncConnectionFields,
} from '../autoSyncSchedule'

function fields(overrides: Partial<AutoSyncConnectionFields> = {}): AutoSyncConnectionFields {
  return {
    autoSyncEnabled: true,
    autoSyncIntervalMinutes: null,
    lastScheduledSuccessAt: null,
    lastScheduledFinishedAt: null,
    autoSyncPausedAt: null,
    autoSyncPauseReason: null,
    lastTestStatus: 'success',
    pendingFullResyncAt: null,
    ...overrides,
  }
}

describe('autoSyncSchedule', () => {
  const platformDefault = 240
  const now = new Date('2026-08-23T18:00:00.000Z')

  it('uses org interval when set, otherwise platform default', () => {
    expect(effectiveAutoSyncIntervalMinutes(null, platformDefault)).toBe(240)
    expect(effectiveAutoSyncIntervalMinutes(60, platformDefault)).toBe(60)
  })

  it('selects a due org when last success is null or interval elapsed', () => {
    expect(isOrgDueForScheduledHarvest(fields(), platformDefault, now)).toBe(true)
    expect(
      isOrgDueForScheduledHarvest(
        fields({ lastScheduledSuccessAt: new Date('2026-08-23T13:59:00.000Z') }),
        platformDefault,
        now,
      ),
    ).toBe(true)
  })

  it('due check is time-only: there is no files-pending disjunct', () => {
    expect(
      isOrgDueForScheduledHarvest(
        fields({ lastScheduledSuccessAt: new Date('2026-08-23T14:01:00.000Z') }),
        platformDefault,
        now,
      ),
    ).toBe(false)
  })

  it('skips disabled, not-due, paused, and re-test-required orgs', () => {
    expect(
      isOrgDueForScheduledHarvest(fields({ autoSyncEnabled: false }), platformDefault, now),
    ).toBe(false)
    expect(
      isOrgDueForScheduledHarvest(
        fields({ lastScheduledSuccessAt: new Date('2026-08-23T14:01:00.000Z') }),
        platformDefault,
        now,
      ),
    ).toBe(false)
    expect(
      isOrgDueForScheduledHarvest(
        fields({ autoSyncPausedAt: new Date('2026-08-23T12:00:00.000Z') }),
        platformDefault,
        now,
      ),
    ).toBe(false)
    expect(
      isOrgDueForScheduledHarvest(fields({ lastTestStatus: null }), platformDefault, now),
    ).toBe(false)
    expect(
      isOrgDueForScheduledHarvest(fields({ lastTestStatus: 'failed' }), platformDefault, now),
    ).toBe(false)
  })

  it('marks re-test required when last test is not success', () => {
    expect(isAutoSyncRetestRequired('success')).toBe(false)
    expect(isAutoSyncRetestRequired(null)).toBe(true)
    expect(isAutoSyncRetestRequired('failed')).toBe(true)
  })

  it('computes nextDueAt from last success + interval (or now when never succeeded)', () => {
    expect(computeNextDueAt(null, 240, now)).toBe(now.toISOString())
    expect(computeNextDueAt(new Date('2026-08-23T14:00:00.000Z'), 240, now)).toBe(
      '2026-08-23T18:00:00.000Z',
    )
  })

  it('toAutoSyncResponse coerces MySQL tinyint enabled to JSON boolean', () => {
    const on = toAutoSyncResponse(
      fields({ autoSyncEnabled: 1 as unknown as boolean, lastTestStatus: null }),
      platformDefault,
      now,
    )
    expect(on.enabled).toBe(true)
    expect(typeof on.enabled).toBe('boolean')
    expect(on.retestRequired).toBe(true)
    expect(typeof on.retestRequired).toBe('boolean')

    const off = toAutoSyncResponse(
      fields({ autoSyncEnabled: 0 as unknown as boolean, lastTestStatus: null }),
      platformDefault,
      now,
    )
    expect(off.enabled).toBe(false)
    expect(typeof off.enabled).toBe('boolean')
    expect(off.retestRequired).toBe(false)
    expect(typeof off.retestRequired).toBe('boolean')
    expect(off.nextDueAt).toBeNull()
  })

  it('toAutoSyncResponse hides nextDue when paused or re-test required', () => {
    const paused = toAutoSyncResponse(
      fields({
        autoSyncPausedAt: new Date('2026-08-23T12:00:00.000Z'),
        autoSyncPauseReason: 'consecutive_failures',
      }),
      platformDefault,
      now,
    )
    expect(paused.nextDueAt).toBeNull()
    expect(paused.pausedAt).toBe('2026-08-23T12:00:00.000Z')
    expect(paused.pauseReason).toBe('consecutive_failures')

    const retest = toAutoSyncResponse(fields({ lastTestStatus: null }), platformDefault, now)
    expect(retest.retestRequired).toBe(true)
    expect(retest.nextDueAt).toBeNull()
  })

  it('treats a queued full resync as due immediately', () => {
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-08-23T17:50:00.000Z'),
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        }),
        platformDefault,
        now,
      ),
    ).toBe(true)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          autoSyncPausedAt: new Date('2026-08-23T12:00:00.000Z'),
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        }),
        platformDefault,
        now,
      ),
    ).toBe(false)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          autoSyncEnabled: false,
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        }),
        platformDefault,
        now,
      ),
    ).toBe(false)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastTestStatus: 'failed',
          pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
        }),
        platformDefault,
        now,
      ),
    ).toBe(false)
  })

  it('exposes pendingFullResyncAt and due-now nextDueAt', () => {
    const queued = toAutoSyncResponse(
      fields({
        lastScheduledSuccessAt: new Date('2026-08-23T17:50:00.000Z'),
        pendingFullResyncAt: new Date('2026-08-23T17:55:00.000Z'),
      }),
      platformDefault,
      now,
    )
    expect(queued.pendingFullResyncAt).toBe('2026-08-23T17:55:00.000Z')
    expect(queued.nextDueAt).toBe(now.toISOString())
  })
})
