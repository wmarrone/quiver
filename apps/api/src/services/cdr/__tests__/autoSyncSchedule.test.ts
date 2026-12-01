import { describe, expect, it } from 'vitest'
import {
  computeNextDueAt,
  computeWeekdayGatedNextDueAt,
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
    pendingFileImportAt: null,
    patientCsvImportedAt: null,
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
    expect(queued.pendingFileImportAt).toBeNull()
    expect(queued.nextDueAt).toBe(now.toISOString())
  })

  it('Tuesday 10:00 Chicago with gate open is due even when last success was 5 minutes ago', () => {
    const tue10 = new Date('2026-09-15T15:00:00.000Z')
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-15T14:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
        platformDefault,
        tue10,
      ),
    ).toBe(true)
  })

  it('QVR-247-AC32: gated practice is due at 06:00 and 20:30 CT; 05:30, 21:00, Saturday 07:00, or ungated fall back to 240-min interval', () => {
    // Tuesday 05:30 CDT (10:30Z), last success 5 min ago -> NOT due
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-15T10:25:00.000Z'),
          patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-09-15T10:30:00.000Z'),
      ),
    ).toBe(false)
    // Tuesday 06:00 CDT (11:00Z), last success 5 min ago -> DUE
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-15T10:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-09-15T11:00:00.000Z'),
      ),
    ).toBe(true)
    // Tuesday 20:30 CDT (2026-09-16T01:30Z), last success 5 min ago -> DUE
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-16T01:25:00.000Z'),
          patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-09-16T01:30:00.000Z'),
      ),
    ).toBe(true)
    // Tuesday 21:00 CDT (2026-09-16T02:00Z) -> NOT due (exclusive close)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-16T01:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-09-16T02:00:00.000Z'),
      ),
    ).toBe(false)
    // Saturday 07:00 CDT (12:00Z) -> NOT due unless 240-min interval passed
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-12T11:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-09-12T12:00:00.000Z'),
      ),
    ).toBe(false)
    // Ungated org during weekday -> falls back to 240-min interval
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-15T14:55:00.000Z'),
          patientCsvImportedAt: null,
        }),
        platformDefault,
        new Date('2026-09-15T15:00:00.000Z'),
      ),
    ).toBe(false)
    // DST spring-forward week (Mon 2026-03-09 06:00 CDT = 11:00Z, 20:30 CDT = 2026-03-10T01:30Z)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-03-09T10:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-03-01T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-03-09T11:00:00.000Z'),
      ),
    ).toBe(true)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-03-10T01:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-03-01T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-03-10T02:00:00.000Z'),
      ),
    ).toBe(false)
    // DST fall-back week (Mon 2026-11-02 06:00 CST = 12:00Z, 20:30 CST = 2026-11-03T02:30Z)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-11-02T11:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-10-01T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-11-02T12:00:00.000Z'),
      ),
    ).toBe(true)
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-11-03T02:55:00.000Z'),
          patientCsvImportedAt: new Date('2026-10-01T00:00:00.000Z'),
        }),
        platformDefault,
        new Date('2026-11-03T03:00:00.000Z'),
      ),
    ).toBe(false)
  })

  it('QVR-247-AC32: weekday nextDueAt advances to 06:00 CT (never 08:00) and skips 21:00 (never 18:00)', () => {
    const tue0500 = new Date('2026-09-15T10:00:00.000Z') // Tue 05:00 CDT
    expect(computeWeekdayGatedNextDueAt(new Date('2026-09-15T09:00:00.000Z'), 240, tue0500)).toBe(
      '2026-09-15T11:00:00.000Z', // 06:00 CDT, NOT 08:00 CDT (13:00Z)
    )
    const tue1045 = new Date('2026-09-15T15:45:00.000Z')
    expect(computeWeekdayGatedNextDueAt(new Date('2026-09-15T15:00:00.000Z'), 240, tue1045)).toBe(
      '2026-09-15T16:00:00.000Z',
    )
    const tue2050 = new Date('2026-09-16T01:50:00.000Z') // Tue 20:50 CDT
    expect(
      computeWeekdayGatedNextDueAt(new Date('2026-09-16T01:00:00.000Z'), 240, tue2050),
    ).not.toBe(
      '2026-09-16T02:00:00.000Z', // skips 21:00 CDT
    )
    expect(
      computeWeekdayGatedNextDueAt(new Date('2026-09-16T01:00:00.000Z'), 240, tue2050),
    ).toBe('2026-09-16T05:00:00.000Z')
    expect(
      computeWeekdayGatedNextDueAt(new Date('2026-09-15T21:00:00.000Z'), 240, tue2050),
    ).toBe(tue2050.toISOString())
  })

  it('gated org uses weekday nextDueAt; ungated stays on the interval', () => {
    const tue1045 = new Date('2026-09-15T15:45:00.000Z')
    const gated = toAutoSyncResponse(
      fields({
        lastScheduledSuccessAt: new Date('2026-09-15T15:00:00.000Z'),
        patientCsvImportedAt: new Date('2026-08-20T00:00:00.000Z'),
      }),
      platformDefault,
      tue1045,
    )
    expect(gated.nextDueAt).toBe('2026-09-15T16:00:00.000Z')
    const ungated = toAutoSyncResponse(
      fields({
        lastScheduledSuccessAt: new Date('2026-09-15T15:00:00.000Z'),
        patientCsvImportedAt: null,
      }),
      platformDefault,
      tue1045,
    )
    expect(ungated.nextDueAt).toBe('2026-09-15T19:00:00.000Z')
  })

  it('file-import flag is due-now overnight and sets nextDueAt to now', () => {
    const overnight = new Date('2026-09-16T04:00:00.000Z')
    expect(
      isOrgDueForScheduledHarvest(
        fields({
          lastScheduledSuccessAt: new Date('2026-09-16T03:50:00.000Z'),
          pendingFileImportAt: new Date('2026-09-16T03:55:00.000Z'),
        }),
        platformDefault,
        overnight,
      ),
    ).toBe(true)
    const queued = toAutoSyncResponse(
      fields({
        lastScheduledSuccessAt: new Date('2026-09-16T03:50:00.000Z'),
        pendingFileImportAt: new Date('2026-09-16T03:55:00.000Z'),
      }),
      platformDefault,
      overnight,
    )
    expect(queued.pendingFileImportAt).toBe('2026-09-16T03:55:00.000Z')
    expect(queued.nextDueAt).toBe(overnight.toISOString())
  })
})
