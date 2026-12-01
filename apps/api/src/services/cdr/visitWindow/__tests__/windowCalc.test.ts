import { describe, expect, it } from 'vitest'
import {
  evaluateOrgVisitWindowState,
  isTier1WindowOpen,
  isTier2WindowOpen,
  isWeekdayCatchUpOpenWindow,
  resolveVisitEnd,
  type RosterVisitRow,
} from '../windowCalc'

const visit = (
  scheduledAtIso: string,
  scheduledEndAtIso: string | null = null,
  defaultDurationSeconds: number | null = null,
  orgId = 1,
): RosterVisitRow => ({
  orgId,
  scheduledAt: new Date(scheduledAtIso),
  scheduledEndAt: scheduledEndAtIso != null ? new Date(scheduledEndAtIso) : null,
  defaultDurationSeconds,
})

describe('visitWindow/windowCalc', () => {
  describe('resolveVisitEnd (QVR-247-AC9)', () => {
    it('prefers scheduledEndAt when non-null and >= scheduledAt', () => {
      const v = visit('2026-09-15T15:00:00.000Z', '2026-09-15T15:45:00.000Z', 1800)
      expect(resolveVisitEnd(v).toISOString()).toBe('2026-09-15T15:45:00.000Z')
    })

    it('falls back to defaultDurationSeconds when scheduledEndAt is null or earlier than start', () => {
      const noEnd = visit('2026-09-15T15:00:00.000Z', null, 1800)
      expect(resolveVisitEnd(noEnd).toISOString()).toBe('2026-09-15T15:30:00.000Z')

      const inverted = visit('2026-09-15T15:00:00.000Z', '2026-09-15T14:30:00.000Z', 2700)
      expect(resolveVisitEnd(inverted).toISOString()).toBe('2026-09-15T15:45:00.000Z')
    })

    it('falls back to 60 minutes when scheduledEndAt and positive defaultDurationSeconds are absent', () => {
      expect(resolveVisitEnd(visit('2026-09-15T15:00:00.000Z')).toISOString()).toBe(
        '2026-09-15T16:00:00.000Z',
      )
      expect(resolveVisitEnd(visit('2026-09-15T15:00:00.000Z', null, 0)).toISOString()).toBe(
        '2026-09-15T16:00:00.000Z',
      )
      expect(resolveVisitEnd(visit('2026-09-15T15:00:00.000Z', null, -60)).toISOString()).toBe(
        '2026-09-15T16:00:00.000Z',
      )
    })
  })

  describe('Tier 2 & Tier 1 bounds (QVR-247-AC1, AC2, AC24)', () => {
    it('opens Tier 2 inclusively from start - 120 min through end + 120 min and closes at +/-121 min', () => {
      const v = visit('2026-09-15T15:00:00.000Z', '2026-09-15T16:00:00.000Z')
      expect(isTier2WindowOpen(v, new Date('2026-09-15T12:59:00.000Z').getTime())).toBe(false)
      expect(isTier2WindowOpen(v, new Date('2026-09-15T13:00:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(v, new Date('2026-09-15T15:30:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(v, new Date('2026-09-15T18:00:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(v, new Date('2026-09-15T18:01:00.000Z').getTime())).toBe(false)
    })

    it('opens Tier 1 inclusively from start - 36h through end + 36h and closes outside', () => {
      const v = visit('2026-09-15T15:00:00.000Z', '2026-09-15T16:00:00.000Z')
      expect(isTier1WindowOpen(v, new Date('2026-09-14T02:59:00.000Z').getTime())).toBe(false)
      expect(isTier1WindowOpen(v, new Date('2026-09-14T03:00:00.000Z').getTime())).toBe(true)
      expect(isTier1WindowOpen(v, new Date('2026-09-17T04:00:00.000Z').getTime())).toBe(true)
      expect(isTier1WindowOpen(v, new Date('2026-09-17T04:01:00.000Z').getTime())).toBe(false)
    })

    it('preserves exact elapsed UTC 5-hour Tier 2 span across spring-forward and fall-back DST', () => {
      // Spring forward in Chicago: Sun 2026-03-08 02:00 CST -> 03:00 CDT (08:00Z).
      // Visit 01:30 CST (07:30Z) to 03:30 CDT (08:30Z) = 1h UTC.
      // Tier 2 spans 05:30Z..10:30Z (exact 5h UTC).
      const spring = visit('2026-03-08T07:30:00.000Z', '2026-03-08T08:30:00.000Z')
      expect(isTier2WindowOpen(spring, new Date('2026-03-08T05:30:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(spring, new Date('2026-03-08T05:29:59.000Z').getTime())).toBe(false)
      expect(isTier2WindowOpen(spring, new Date('2026-03-08T10:30:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(spring, new Date('2026-03-08T10:30:01.000Z').getTime())).toBe(false)

      // Fall back in Chicago: Sun 2026-11-01 02:00 CDT -> 01:00 CST (07:00Z).
      const fall = visit('2026-11-01T06:30:00.000Z', '2026-11-01T07:30:00.000Z')
      expect(isTier2WindowOpen(fall, new Date('2026-11-01T04:30:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(fall, new Date('2026-11-01T09:30:00.000Z').getTime())).toBe(true)
      expect(isTier2WindowOpen(fall, new Date('2026-11-01T09:30:01.000Z').getTime())).toBe(false)
    })
  })

  describe('isWeekdayCatchUpOpenWindow (QVR-247-AC8, AC24)', () => {
    it('is true Mon-Fri [06:00, 06:10) America/Chicago across CDT and CST and false outside/weekends', () => {
      // CDT (UTC-5): Mon 2026-03-09 06:00 CDT = 11:00Z (day after spring-forward)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-03-09T10:59:00.000Z'))).toBe(false)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-03-09T11:00:00.000Z'))).toBe(true)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-03-09T11:05:00.000Z'))).toBe(true)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-03-09T11:09:59.000Z'))).toBe(true)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-03-09T11:10:00.000Z'))).toBe(false)

      // CST (UTC-6): Mon 2026-11-02 06:00 CST = 12:00Z (day after fall-back)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-11-02T11:59:00.000Z'))).toBe(false)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-11-02T12:00:00.000Z'))).toBe(true)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-11-02T12:05:00.000Z'))).toBe(true)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-11-02T12:10:00.000Z'))).toBe(false)

      // Weekend: Saturday 06:00 CDT & Sunday 06:00 CDT
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-09-19T11:00:00.000Z'))).toBe(false)
      expect(isWeekdayCatchUpOpenWindow(new Date('2026-09-20T11:00:00.000Z'))).toBe(false)
    })
  })

  describe('evaluateOrgVisitWindowState (QVR-247-AC5, AC8, AC11)', () => {
    it('unions multiple visits and keeps Tier 2 open across adjacent visits', () => {
      const visits = [
        visit('2026-09-15T14:00:00.000Z', '2026-09-15T14:30:00.000Z'), // Tier 2 ends 16:30Z
        visit('2026-09-15T17:00:00.000Z', '2026-09-15T18:00:00.000Z'), // Tier 2 starts 15:00Z
      ]
      const state = evaluateOrgVisitWindowState(visits, new Date('2026-09-15T16:45:00.000Z'), false)
      expect(state.hasOpenTier2).toBe(true)
      expect(state.trigger).toBe('tier2')
    })

    it('gives Tier 2 precedence over weekday catch-up when both are open (AC-05)', () => {
      // Tue 2026-09-15 06:00 CDT = 11:00Z; visit at 07:30 CDT (12:30Z) is inside Tier 2
      const now = new Date('2026-09-15T11:00:00.000Z')
      const state = evaluateOrgVisitWindowState(
        [visit('2026-09-15T12:30:00.000Z', '2026-09-15T13:30:00.000Z')],
        now,
        true,
      )
      expect(state.hasOpenTier2).toBe(true)
      expect(state.hasOpenTier1).toBe(true)
      expect(state.trigger).toBe('tier2')
    })

    it('picks catch_up during weekday 06:00 CT when only Tier 1 is open, and distinguishes today vs yesterday/tomorrow visits', () => {
      // Tue 2026-09-15 06:00 CDT = 11:00Z; today CT bounds: 2026-09-15T05:00Z .. 2026-09-16T05:00Z
      const now = new Date('2026-09-15T11:00:00.000Z')
      const withToday = evaluateOrgVisitWindowState(
        [
          visit('2026-09-14T20:00:00.000Z'), // yesterday (in Tier 1)
          visit('2026-09-15T19:00:00.000Z'), // today 14:00 CDT
          visit('2026-09-15T15:00:00.000Z'), // today 10:00 CDT (earliest today)
        ],
        now,
        true,
      )
      expect(withToday.trigger).toBe('catch_up')
      expect(withToday.earliestTodayVisitMs).toBe(new Date('2026-09-15T15:00:00.000Z').getTime())
      expect(withToday.earliestOpenTier1VisitMs).toBe(
        new Date('2026-09-14T20:00:00.000Z').getTime(),
      )

      const yesterdayOnly = evaluateOrgVisitWindowState(
        [visit('2026-09-14T20:00:00.000Z')],
        now,
        true,
      )
      expect(yesterdayOnly.trigger).toBe('catch_up')
      expect(yesterdayOnly.earliestTodayVisitMs).toBeNull()
      expect(yesterdayOnly.earliestOpenTier1VisitMs).toBe(
        new Date('2026-09-14T20:00:00.000Z').getTime(),
      )

      // Same Tier 1-only visit outside catch-up window yields null trigger (AC-07)
      const outsideCatchUp = evaluateOrgVisitWindowState(
        [visit('2026-09-15T15:00:00.000Z')],
        new Date('2026-09-15T11:10:00.000Z'),
        false,
      )
      expect(outsideCatchUp.hasOpenTier1).toBe(true)
      expect(outsideCatchUp.hasOpenTier2).toBe(false)
      expect(outsideCatchUp.trigger).toBeNull()
    })
  })
})
