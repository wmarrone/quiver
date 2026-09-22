import {
  CIVIL_FALLBACK_TIME_ZONE,
  resolveCivilTimeZone,
  wallPartsInZone,
  wallToUtc,
} from '../time/civilDate'

/** Unattributed rows and locations with a null TZ use Central. */
export const FINANCIAL_FALLBACK_TIME_ZONE = CIVIL_FALLBACK_TIME_ZONE

export {
  calendarDateInZone,
  utcCalendarDate,
  wallPartsInZone,
  wallToUtc,
} from '../time/civilDate'

export type LocationMonthWindow = {
  locationId: number
  timeZone: string
  year: number
  month: number
  startInclusive: Date
  endExclusive: Date
}

export function resolveFinancialTimeZone(timeZone: string | null | undefined): string {
  return resolveCivilTimeZone(timeZone)
}

export function currentMonthWindow(asOf: Date, timeZone: string): LocationMonthWindow {
  const wall = wallPartsInZone(asOf, timeZone)
  const startInclusive = wallToUtc(wall.year, wall.month, 1, 0, 0, timeZone)
  const nextMonth = wall.month === 12 ? 1 : wall.month + 1
  const nextYear = wall.month === 12 ? wall.year + 1 : wall.year
  const endExclusive = wallToUtc(nextYear, nextMonth, 1, 0, 0, timeZone)
  return {
    locationId: 0,
    timeZone,
    year: wall.year,
    month: wall.month,
    startInclusive,
    endExclusive,
  }
}

function utcMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day))
}

function nextUtcMonthStart(year: number, month: number): Date {
  const nextMonth = month === 12 ? 1 : month + 1
  const nextYear = month === 12 ? year + 1 : year
  return utcMidnight(nextYear, nextMonth, 1)
}

/**
 * Suno civil dates in the location's current wall month, through today's
 * wall date. Bounds are UTC midnight of those calendar days.
 */
export function civilDateThroughAsOf(asOf: Date, timeZone: string): LocationMonthWindow {
  const wall = wallPartsInZone(asOf, timeZone)
  const startInclusive = utcMidnight(wall.year, wall.month, 1)
  const asOfEndExclusive = utcMidnight(wall.year, wall.month, wall.day + 1)
  const monthEndExclusive = nextUtcMonthStart(wall.year, wall.month)
  const endExclusive =
    asOfEndExclusive.getTime() < monthEndExclusive.getTime() ? asOfEndExclusive : monthEndExclusive
  return {
    locationId: 0,
    timeZone,
    year: wall.year,
    month: wall.month,
    startInclusive,
    endExclusive,
  }
}

/**
 * Suno civil dates after today and still in the location's current wall month.
 * Empty when as-of is the last local day of the month (`start === end`).
 */
export function civilDateUpcoming(asOf: Date, timeZone: string): LocationMonthWindow {
  const wall = wallPartsInZone(asOf, timeZone)
  const startInclusive = utcMidnight(wall.year, wall.month, wall.day + 1)
  const endExclusive = nextUtcMonthStart(wall.year, wall.month)
  return {
    locationId: 0,
    timeZone,
    year: wall.year,
    month: wall.month,
    startInclusive,
    endExclusive,
  }
}

export function endOfLocalDayExclusive(asOf: Date, timeZone: string): Date {
  const wall = wallPartsInZone(asOf, timeZone)
  const noon = wallToUtc(wall.year, wall.month, wall.day, 12, 0, timeZone)
  const next = new Date(noon.getTime() + 24 * 60 * 60 * 1000)
  const nextWall = wallPartsInZone(next, timeZone)
  return wallToUtc(nextWall.year, nextWall.month, nextWall.day, 0, 0, timeZone)
}

export function isInWindow(instant: Date | null, window: LocationMonthWindow): boolean {
  if (instant == null) return false
  const t = instant.getTime()
  return t >= window.startInclusive.getTime() && t < window.endExclusive.getTime()
}
