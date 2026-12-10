import { describe, expect, it } from 'vitest'
import {
  CARE_PRESENTER_DEFAULT_TIME_ZONE,
  LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN,
  LAUNCH_LOOKUP_MAX_TODAYS_VISITS,
  isSameCalendarDayInZone,
  presenterCalendarDateInZone,
  resolvePresenterTimeZone,
} from '../index.js'

describe('cdrLaunchLookup constants and presenter same-day owner (QVR-245)', () => {
  it('pins the launch lookup caps', () => {
    expect(LAUNCH_LOOKUP_MAX_TODAYS_VISITS).toBe(10)
    expect(LAUNCH_LOOKUP_APPOINTMENT_ID_MAX_LEN).toBe(20)
  })

  it('resolvePresenterTimeZone accepts valid IANA zones and falls back to Central on null/empty/invalid', () => {
    expect(resolvePresenterTimeZone('America/Los_Angeles')).toBe('America/Los_Angeles')
    expect(resolvePresenterTimeZone('America/New_York')).toBe('America/New_York')
    expect(resolvePresenterTimeZone('Pacific/Honolulu')).toBe('Pacific/Honolulu')
    expect(resolvePresenterTimeZone(null)).toBe(CARE_PRESENTER_DEFAULT_TIME_ZONE)
    expect(resolvePresenterTimeZone(undefined)).toBe(CARE_PRESENTER_DEFAULT_TIME_ZONE)
    expect(resolvePresenterTimeZone('')).toBe(CARE_PRESENTER_DEFAULT_TIME_ZONE)
    expect(resolvePresenterTimeZone('   ')).toBe(CARE_PRESENTER_DEFAULT_TIME_ZONE)
    expect(resolvePresenterTimeZone('Not/A_Real_Zone')).toBe(CARE_PRESENTER_DEFAULT_TIME_ZONE)
  })

  it('isSameCalendarDayInZone matches local day in the resolved zone (UTC tomorrow = local today)', () => {
    // 2026-12-10T02:30:00Z is 2026-12-09 20:30 America/Chicago (still Dec 9 locally)
    // 2026-12-09T15:00:00Z is 2026-12-09 09:00 America/Chicago
    const res = isSameCalendarDayInZone(
      '2026-12-10T02:30:00.000Z',
      '2026-12-09T15:00:00.000Z',
      'America/Chicago',
    )
    expect(res).toEqual({ sameDay: true, timeZone: 'America/Chicago' })

    // Same instant in America/New_York is 21:30 Dec 9, while 05:30Z Dec 10 is 00:30 Dec 10 (different day)
    const eastNextDay = isSameCalendarDayInZone(
      '2026-12-10T05:30:00.000Z',
      '2026-12-09T15:00:00.000Z',
      'America/New_York',
    )
    expect(eastNextDay).toEqual({ sameDay: false, timeZone: 'America/New_York' })

    // Null or invalid zone resolves to CARE_PRESENTER_DEFAULT_TIME_ZONE and returns that resolved zone
    const nullZone = isSameCalendarDayInZone(
      '2026-12-10T02:30:00.000Z',
      '2026-12-09T15:00:00.000Z',
      null,
    )
    expect(nullZone).toEqual({ sameDay: true, timeZone: CARE_PRESENTER_DEFAULT_TIME_ZONE })

    const invalidZone = isSameCalendarDayInZone(
      '2026-12-10T02:30:00.000Z',
      '2026-12-09T15:00:00.000Z',
      'Mars/Olympus_Mons',
    )
    expect(invalidZone).toEqual({ sameDay: true, timeZone: CARE_PRESENTER_DEFAULT_TIME_ZONE })

    // Invalid ISO fails closed
    expect(isSameCalendarDayInZone('not-a-date', '2026-12-09T15:00:00.000Z', null)).toEqual({
      sameDay: false,
      timeZone: CARE_PRESENTER_DEFAULT_TIME_ZONE,
    })

    // Single presenterCalendarDateInZone owner returns resolved zone + local date for valid/null/invalid zones
    expect(presenterCalendarDateInZone('2026-12-10T02:30:00.000Z', 'Not/A_Zone')).toEqual({
      calendarDate: '2026-12-09',
      timeZone: CARE_PRESENTER_DEFAULT_TIME_ZONE,
    })
  })
})
