import {
  RPT_SUGGESTION_FULL_TIME_WEEKDAY_COUNT,
  RPT_SUGGESTION_LOOKBACK_WEEKS,
  RPT_SUGGESTION_WEEKDAY_WEEK_FLOOR,
  RPT_SUGGESTION_WEEKLY_HOURS_STEP,
  type QuiverAppointmentTypeKey,
  type RptSuggestionClockSource,
  type RptSuggestionWeekdayWindow,
} from '@quiver/types'
import {
  hhMmFromMinutes,
  minutesFromMidnight,
  wallPartsInZone,
  wallToUtc,
  weekdayFromYmd,
  type WallParts,
} from '../time/civilDate'

export type SuggestionVisitRow = {
  locationId: number
  providerEhrUserId: number | null
  scheduledAt: Date
  scheduledEndAt: Date | null
  appointmentTypeId: number | null
  apiSourceUpdatedAt: Date | null
  csvSourceUpdatedAt: Date | null
  sharedFieldsSourceUpdatedAt: Date | null
  defaultDurationSeconds: number | null
}

export function visitClockSource(row: {
  apiSourceUpdatedAt: Date | null
  csvSourceUpdatedAt: Date | null
  sharedFieldsSourceUpdatedAt: Date | null
}): RptSuggestionClockSource {
  if (row.apiSourceUpdatedAt == null) return 'csv'
  if (row.csvSourceUpdatedAt == null) return 'api'
  const shared = row.sharedFieldsSourceUpdatedAt?.getTime()
  if (shared != null && shared === row.csvSourceUpdatedAt.getTime()) return 'csv'
  return 'api'
}

export function visitWallParts(
  scheduledAt: Date,
  _source: RptSuggestionClockSource,
  timeZone: string,
): WallParts {
  return wallPartsInZone(scheduledAt, timeZone)
}

export function localMondayStart(asOf: Date, timeZone: string): Date {
  const wall = wallPartsInZone(asOf, timeZone)
  const dow = weekdayFromYmd(wall.year, wall.month, wall.day)
  const daysFromMonday = (dow + 6) % 7
  return wallToUtc(wall.year, wall.month, wall.day - daysFromMonday, 0, 0, timeZone)
}

export function twelveWeekWindow(
  asOf: Date,
  timeZone: string,
): { startInclusive: Date; endExclusive: Date } {
  const endExclusive = localMondayStart(asOf, timeZone)
  const endWall = wallPartsInZone(endExclusive, timeZone)
  const startInclusive = wallToUtc(
    endWall.year,
    endWall.month,
    endWall.day - RPT_SUGGESTION_LOOKBACK_WEEKS * 7,
    0,
    0,
    timeZone,
  )
  return { startInclusive, endExclusive }
}

export function operatingScheduleKeyForCountedDays(
  countedWeekdays: number,
): 'full_time' | 'part_time' | null {
  if (countedWeekdays >= RPT_SUGGESTION_FULL_TIME_WEEKDAY_COUNT) return 'full_time'
  if (countedWeekdays > 0) return 'part_time'
  return null
}

/** Monday YYYY-MM-DD of the visit's local calendar week. */
export function localWeekMondayKey(
  parts: Pick<WallParts, 'year' | 'month' | 'day'>,
): string {
  const dow = weekdayFromYmd(parts.year, parts.month, parts.day)
  const daysFromMonday = (dow + 6) % 7
  const monday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day - daysFromMonday))
  return monday.toISOString().slice(0, 10)
}

export function resolveEndMinutes(args: {
  scheduledAt: Date
  scheduledEndAt: Date | null
  defaultDurationSeconds: number | null
  source: RptSuggestionClockSource
  timeZone: string
  startParts: WallParts
}): { endMinutes: number | null; noEndStamp: boolean; overnightCapped: boolean } {
  let endInstant: Date | null = args.scheduledEndAt
  if (endInstant == null && args.defaultDurationSeconds != null && args.defaultDurationSeconds > 0) {
    endInstant = new Date(args.scheduledAt.getTime() + args.defaultDurationSeconds * 1000)
  }
  if (endInstant == null) {
    return { endMinutes: null, noEndStamp: true, overnightCapped: false }
  }

  const endParts = visitWallParts(endInstant, args.source, args.timeZone)
  const startDate = `${args.startParts.year}-${String(args.startParts.month).padStart(2, '0')}-${String(args.startParts.day).padStart(2, '0')}`
  const endDate = `${endParts.year}-${String(endParts.month).padStart(2, '0')}-${String(endParts.day).padStart(2, '0')}`
  if (endDate > startDate) {
    return { endMinutes: 24 * 60, noEndStamp: false, overnightCapped: true }
  }
  const endMinutes = minutesFromMidnight(endParts.hour, endParts.minute)
  const startMinutes = minutesFromMidnight(args.startParts.hour, args.startParts.minute)
  if (endMinutes <= startMinutes) {
    return { endMinutes: 24 * 60, noEndStamp: false, overnightCapped: true }
  }
  return { endMinutes, noEndStamp: false, overnightCapped: false }
}

export type VisitEnvelopePoint = {
  weekday: number
  weekKey: string
  startMinutes: number
  endMinutes: number | null
  noEndStamp: boolean
}

export function visitToEnvelopePoint(
  row: SuggestionVisitRow,
  timeZone: string,
): VisitEnvelopePoint {
  const source = visitClockSource(row)
  const startParts = visitWallParts(row.scheduledAt, source, timeZone)
  const end = resolveEndMinutes({
    scheduledAt: row.scheduledAt,
    scheduledEndAt: row.scheduledEndAt,
    defaultDurationSeconds: row.defaultDurationSeconds,
    source,
    timeZone,
    startParts,
  })
  return {
    weekday: weekdayFromYmd(startParts.year, startParts.month, startParts.day),
    weekKey: localWeekMondayKey(startParts),
    startMinutes: minutesFromMidnight(startParts.hour, startParts.minute),
    endMinutes: end.endMinutes,
    noEndStamp: end.noEndStamp,
  }
}

export function roundToStep(value: number, step: number): number {
  if (step <= 0) return value
  return Math.round(value / step) * step
}

export function computeWeekdayEnvelopes(
  points: readonly VisitEnvelopePoint[],
  weekFloor: number = RPT_SUGGESTION_WEEKDAY_WEEK_FLOOR,
): RptSuggestionWeekdayWindow[] {
  const byDay = new Map<number, { weeks: Set<string>; minStart: number; maxEnd: number | null }>()
  for (const point of points) {
    let bucket = byDay.get(point.weekday)
    if (bucket == null) {
      bucket = { weeks: new Set(), minStart: point.startMinutes, maxEnd: point.endMinutes }
      byDay.set(point.weekday, bucket)
    }
    bucket.weeks.add(point.weekKey)
    if (point.startMinutes < bucket.minStart) bucket.minStart = point.startMinutes
    if (point.endMinutes != null) {
      bucket.maxEnd = bucket.maxEnd == null ? point.endMinutes : Math.max(bucket.maxEnd, point.endMinutes)
    }
  }

  const windows: RptSuggestionWeekdayWindow[] = []
  for (const dayOfWeek of [0, 1, 2, 3, 4, 5, 6]) {
    const bucket = byDay.get(dayOfWeek)
    if (bucket == null || bucket.weeks.size < weekFloor) continue
    windows.push({
      dayOfWeek,
      opensAt: hhMmFromMinutes(bucket.minStart),
      closesAt: bucket.maxEnd == null ? null : hhMmFromMinutes(bucket.maxEnd),
      weeksObserved: bucket.weeks.size,
    })
  }
  return windows
}

export function weeklyHoursFromWindows(windows: readonly RptSuggestionWeekdayWindow[]): number {
  let minutes = 0
  for (const window of windows) {
    if (window.opensAt == null || window.closesAt == null) continue
    const [oh, om] = window.opensAt.split(':').map((n) => Number.parseInt(n, 10))
    const [ch, cm] = window.closesAt.split(':').map((n) => Number.parseInt(n, 10))
    minutes += minutesFromMidnight(ch ?? 0, cm ?? 0) - minutesFromMidnight(oh ?? 0, om ?? 0)
  }
  return roundToStep(minutes / 60, RPT_SUGGESTION_WEEKLY_HOURS_STEP)
}

export function guessQuiverAppointmentTypeKey(name: string): QuiverAppointmentTypeKey | null {
  const normalized = name.trim().toLowerCase()
  if (normalized.length === 0) return null
  if (/\btest\s*(?:and|&)\s*fit\b/.test(normalized)) return 'test_and_fit'
  if (/\bhearing\s+test\b/.test(normalized) || /\baudiogram\b/.test(normalized) || /\baudg\b/.test(normalized)) {
    return 'testing'
  }
  if (/\btest\b/.test(normalized)) return null
  if (/\bfitting\b/.test(normalized) || /\bdelivery\b/.test(normalized) || /\bdispense\b/.test(normalized)) {
    return 'fitting'
  }
  return null
}

export function distinctWeekCount(points: readonly VisitEnvelopePoint[]): number {
  return new Set(points.map((p) => p.weekKey)).size
}

