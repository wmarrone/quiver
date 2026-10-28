import { describe, expect, it } from 'vitest'
import {
  civilDateThroughAsOf,
  civilDateUpcoming,
  currentMonthWindow,
  endOfLocalDayExclusive,
  FINANCIAL_FALLBACK_TIME_ZONE,
  isInWindow,
  utcCalendarDate,
  wallPartsInZone,
} from '../locationMonthWindow'

describe('locationMonthWindow', () => {
  it('Chicago September starts after UTC September 1 00:00', () => {
    const asOf = new Date('2026-09-15T17:00:00.000Z')
    const window = currentMonthWindow(asOf, 'America/Chicago')
    expect(window.year).toBe(2026)
    expect(window.month).toBe(9)
    // CDT is UTC-5; local Sep 1 00:00 is Sep 1 05:00 UTC.
    expect(window.startInclusive.toISOString()).toBe('2026-09-01T05:00:00.000Z')
    expect(window.endExclusive.toISOString()).toBe('2026-10-01T05:00:00.000Z')
  })

  it('an instant still August in Chicago is outside September', () => {
    const asOf = new Date('2026-09-15T17:00:00.000Z')
    const window = currentMonthWindow(asOf, 'America/Chicago')
    const stillAugust = new Date('2026-09-01T04:30:00.000Z')
    expect(wallPartsInZone(stillAugust, 'America/Chicago').month).toBe(8)
    expect(isInWindow(stillAugust, window)).toBe(false)
  })

  it('UTC month boundary is not used for a US location', () => {
    const asOf = new Date('2026-09-01T02:00:00.000Z')
    const chicago = currentMonthWindow(asOf, 'America/Chicago')
    const utc = currentMonthWindow(asOf, 'UTC')
    expect(chicago.month).toBe(8)
    expect(utc.month).toBe(9)
  })

  it('calendar-date through-as-of includes UTC midnight Sep 1 and stops after as-of day', () => {
    const asOf = new Date('2026-09-16T18:30:00.000Z')
    const window = civilDateThroughAsOf(asOf, 'America/Chicago')
    expect(window.startInclusive.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(window.endExclusive.toISOString()).toBe('2026-09-17T00:00:00.000Z')
    expect(isInWindow(new Date('2026-09-01T00:00:00.000Z'), window)).toBe(true)
    expect(isInWindow(new Date('2026-09-16T00:00:00.000Z'), window)).toBe(true)
    expect(isInWindow(new Date('2026-09-17T00:00:00.000Z'), window)).toBe(false)
    expect(isInWindow(new Date('2026-09-24T00:00:00.000Z'), window)).toBe(false)
  })

  it('calendar-date upcoming is after as-of through month end', () => {
    const asOf = new Date('2026-09-16T18:30:00.000Z')
    const window = civilDateUpcoming(asOf, 'America/Chicago')
    expect(window.startInclusive.toISOString()).toBe('2026-09-17T00:00:00.000Z')
    expect(window.endExclusive.toISOString()).toBe('2026-10-01T00:00:00.000Z')
    expect(isInWindow(new Date('2026-09-16T00:00:00.000Z'), window)).toBe(false)
    expect(isInWindow(new Date('2026-09-24T00:00:00.000Z'), window)).toBe(true)
  })

  it('utcCalendarDate is the ISO UTC day, not Chicago wall', () => {
    expect(utcCalendarDate(new Date('2026-09-01T00:00:00.000Z'))).toBe('2026-09-01')
  })

  it('end of local day is exclusive midnight next calendar day', () => {
    const asOf = new Date('2026-09-14T21:00:00.000Z')
    const eod = endOfLocalDayExclusive(asOf, FINANCIAL_FALLBACK_TIME_ZONE)
    const wall = wallPartsInZone(eod, FINANCIAL_FALLBACK_TIME_ZONE)
    expect(wall.hour).toBe(0)
    expect(wall.minute).toBe(0)
    expect(wall.day).toBe(15)
  })
})
