import { isUsTimeZoneId } from '@quiver/types'

/** Unattributed rows and locations with a null TZ use Central. */
export const FINANCIAL_FALLBACK_TIME_ZONE = 'America/Chicago'

export type LocationMonthWindow = {
  locationId: number
  timeZone: string
  year: number
  month: number
  startInclusive: Date
  endExclusive: Date
}

type WallParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

export function resolveFinancialTimeZone(timeZone: string | null | undefined): string {
  if (timeZone != null && isUsTimeZoneId(timeZone)) return timeZone
  return FINANCIAL_FALLBACK_TIME_ZONE
}

export function wallPartsInZone(instant: Date, timeZone: string): WallParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  )
  return {
    year: Number.parseInt(parts.year ?? '0', 10),
    month: Number.parseInt(parts.month ?? '0', 10),
    day: Number.parseInt(parts.day ?? '0', 10),
    hour: Number.parseInt(parts.hour ?? '0', 10),
    minute: Number.parseInt(parts.minute ?? '0', 10),
  }
}

export function wallToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0)
  for (let i = 0; i < 4; i++) {
    const seen = wallPartsInZone(new Date(utc), timeZone)
    const seenAsUtc = Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, 0)
    const target = Date.UTC(year, month - 1, day, hour, minute, 0)
    const delta = target - seenAsUtc
    utc += delta
    if (delta === 0) break
  }
  return new Date(utc)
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

/** UTC calendar day of a Suno civil stamp stored as UTC midnight. */
export function utcCalendarDate(instant: Date): string {
  return instant.toISOString().slice(0, 10)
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

export function calendarDateInZone(instant: Date, timeZone: string): string {
  const wall = wallPartsInZone(instant, timeZone)
  const mm = String(wall.month).padStart(2, '0')
  const dd = String(wall.day).padStart(2, '0')
  return `${wall.year}-${mm}-${dd}`
}

export function isInWindow(instant: Date | null, window: LocationMonthWindow): boolean {
  if (instant == null) return false
  const t = instant.getTime()
  return t >= window.startInclusive.getTime() && t < window.endExclusive.getTime()
}
