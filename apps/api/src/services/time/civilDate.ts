import { isUsTimeZoneId } from '@quiver/types'

/** Unattributed rows and locations with a null TZ use Central. */
export const CIVIL_FALLBACK_TIME_ZONE = 'America/Chicago'

/** @deprecated Use CIVIL_FALLBACK_TIME_ZONE. Kept so financial re-exports stay stable. */
export const FINANCIAL_FALLBACK_TIME_ZONE = CIVIL_FALLBACK_TIME_ZONE

export type WallParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

export function resolveCivilTimeZone(timeZone: string | null | undefined): string {
  if (timeZone != null && isUsTimeZoneId(timeZone)) return timeZone
  return CIVIL_FALLBACK_TIME_ZONE
}

/** @deprecated Use resolveCivilTimeZone. */
export function resolveFinancialTimeZone(timeZone: string | null | undefined): string {
  return resolveCivilTimeZone(timeZone)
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

/** UTC calendar day of an instant stored as a UTC timestamp. */
export function utcCalendarDate(instant: Date): string {
  return instant.toISOString().slice(0, 10)
}

/**
 * Calendar day for a DATE column. The MySQL connection timezone is Z, so mysql2
 * returns a Date at UTC midnight. A string is already YYYY-MM-DD.
 */
export function toIsoDateOnly(val: string | Date | null): string | null {
  if (val == null) return null
  if (typeof val === 'string') return val.slice(0, 10)
  return utcCalendarDate(val)
}

export function utcWallParts(instant: Date): WallParts {
  return {
    year: instant.getUTCFullYear(),
    month: instant.getUTCMonth() + 1,
    day: instant.getUTCDate(),
    hour: instant.getUTCHours(),
    minute: instant.getUTCMinutes(),
  }
}

export function calendarDateInZone(instant: Date, timeZone: string): string {
  const wall = wallPartsInZone(instant, timeZone)
  const mm = String(wall.month).padStart(2, '0')
  const dd = String(wall.day).padStart(2, '0')
  return `${wall.year}-${mm}-${dd}`
}

export function wallPartsToHhMm(parts: Pick<WallParts, 'hour' | 'minute'>): string {
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`
}

export function minutesFromMidnight(hour: number, minute: number): number {
  return hour * 60 + minute
}

export function hhMmFromMinutes(totalMinutes: number): string {
  const capped = Math.min(24 * 60, Math.max(0, totalMinutes))
  const hour = Math.floor(capped / 60)
  const minute = capped % 60
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/** JS weekday (0 = Sunday) for a Y-M-D calendar date, timezone-independent. */
export function weekdayFromYmd(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}
