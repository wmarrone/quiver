import { calendarDateInZone, resolveCivilTimeZone, utcCalendarDate } from '../time/civilDate'

/**
 * Fields the visit date is derived from. `scheduledAt` is shared. `startedAt`
 * is API-owned. CSV owns the shared stamp only when its provenance instant
 * equals `sharedFieldsSourceUpdatedAt` — a CSV write that loses the shared
 * merge still sets `csvSourceUpdatedAt`, and must not redate the HTTP instant.
 */
export type VisitAnchorDateInput = {
  scheduledAt?: Date | null
  startedAt?: Date | null
  csvSourceUpdatedAt?: Date | string | null
  sharedFieldsSourceUpdatedAt?: Date | string | null
}

/** UTC calendar day of a CSV-composed `scheduledAt`. Does not read `startedAt`. */
export function csvVisitAnchorDate(scheduledAt: Date | null | undefined): string | null {
  if (scheduledAt == null || Number.isNaN(scheduledAt.getTime())) return null
  return utcCalendarDate(scheduledAt)
}

/** Location-local calendar day of an HTTP instant (`scheduledAt`, else `startedAt`). */
export function httpVisitAnchorDate(
  scheduledAt: Date | null | undefined,
  startedAt: Date | null | undefined,
  timeZone: string | null | undefined,
): string | null {
  const instant = scheduledAt ?? startedAt ?? null
  if (instant == null || Number.isNaN(instant.getTime())) return null
  return calendarDateInZone(instant, resolveCivilTimeZone(timeZone))
}

/** True when the file feed last applied the shared stamp (`scheduled_at`). */
export function csvOwnsSharedVisitStamp(row: VisitAnchorDateInput): boolean {
  const csvAt = coerceInstant(row.csvSourceUpdatedAt)
  const sharedAt = coerceInstant(row.sharedFieldsSourceUpdatedAt)
  return csvAt != null && sharedAt != null && csvAt.getTime() === sharedAt.getTime()
}

/**
 * Visit date (calendar date) of the stamp that currently owns `scheduled_at`.
 * CSV ownership uses that composed instant only. A CSV write can win shared
 * fields (`status`, `deactivated_at`) without a parseable appointment time;
 * `scheduled_at` stays null and the date is the clinic day of `started_at`,
 * which is always an API instant. Otherwise the stamp is an HTTP instant and
 * the location zone applies (Central when the zone is missing).
 */
export function visitAnchorDateForRow(
  row: VisitAnchorDateInput,
  timeZone: string | null | undefined,
): string | null {
  if (csvOwnsSharedVisitStamp(row)) {
    const composed = csvVisitAnchorDate(row.scheduledAt)
    if (composed != null) return composed
    return httpVisitAnchorDate(null, row.startedAt, timeZone)
  }
  return httpVisitAnchorDate(row.scheduledAt, row.startedAt, timeZone)
}

const ISO_DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Read-side calendar date (`YYYY-MM-DD`) for a stored `cdr_visit` row.
 *
 * Uses the stored `visit_anchor_date` column first (a calendar `DATE` with no time zone).
 * When `visit_anchor_date` is null, converts `fallbackAnchorAt` (`visit_anchor_at` /
 * `scheduled_at` / `started_at`) in `resolveCivilTimeZone(timeZone)` (location's valid
 * US IANA zone, or `CIVIL_FALLBACK_TIME_ZONE` `'America/Chicago'` when unset — never UTC).
 */
export function resolveVisitCalendarDate(
  visitAnchorDate: unknown,
  fallbackAnchorAt: unknown,
  timeZone?: string | null,
): string | null {
  if (typeof visitAnchorDate === 'string' && visitAnchorDate.length >= 10) {
    return visitAnchorDate.slice(0, 10)
  }
  if (visitAnchorDate instanceof Date && !Number.isNaN(visitAnchorDate.getTime())) {
    return utcCalendarDate(visitAnchorDate)
  }
  if (typeof fallbackAnchorAt === 'string' && ISO_DATE_ONLY_RE.test(fallbackAnchorAt)) {
    return fallbackAnchorAt
  }
  const anchor = coerceInstant(
    fallbackAnchorAt instanceof Date || typeof fallbackAnchorAt === 'string'
      ? fallbackAnchorAt
      : null,
  )
  if (anchor != null) {
    return calendarDateInZone(anchor, resolveCivilTimeZone(timeZone))
  }
  return null
}

function coerceInstant(value: Date | string | null | undefined): Date | null {
  if (value == null) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}
