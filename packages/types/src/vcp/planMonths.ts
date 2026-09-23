import { PLANNER_REFERENCE_TIME_ZONE } from '../timeZones.js'

/** Canonical plan calendar month. `month` is 1–12 (January = 1). */
export type VcpPlanMonth = {
  year: number
  month: number
}

const MONTH_KEY = /^(\d{4})-(\d{2})$/
const START_DATE = /^(\d{4})-(\d{2})-01$/

export function isVcpPlanMonth(value: unknown): value is VcpPlanMonth {
  if (value == null || typeof value !== 'object') return false
  const rec = value as { year?: unknown; month?: unknown }
  return (
    typeof rec.year === 'number' &&
    Number.isInteger(rec.year) &&
    typeof rec.month === 'number' &&
    Number.isInteger(rec.month) &&
    rec.month >= 1 &&
    rec.month <= 12
  )
}

export function monthKey(m: VcpPlanMonth): string {
  return `${m.year}-${String(m.month).padStart(2, '0')}`
}

export function parseMonthKey(key: string): VcpPlanMonth | null {
  const match = MONTH_KEY.exec(key)
  if (match == null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isInteger(year) || month < 1 || month > 12) return null
  return { year, month }
}

/** First-of-month date (`YYYY-MM-01`) → plan month. The string is a calendar label, not an instant. */
export function planMonthFromStartDate(startDate: string): VcpPlanMonth | null {
  const match = START_DATE.exec(startDate)
  if (match == null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isInteger(year) || month < 1 || month > 12) return null
  return { year, month }
}

export function startDateFromPlanMonth(m: VcpPlanMonth): string {
  return `${monthKey(m)}-01`
}

export function addPlanMonths(m: VcpPlanMonth, delta: number): VcpPlanMonth {
  const zeroBased = m.year * 12 + (m.month - 1) + delta
  const year = Math.floor(zeroBased / 12)
  const month = (zeroBased % 12) + 1
  return { year, month }
}

export function comparePlanMonths(a: VcpPlanMonth, b: VcpPlanMonth): number {
  if (a.year !== b.year) return a.year - b.year
  return a.month - b.month
}

export function planMonthsFromStart(start: VcpPlanMonth, count: number): VcpPlanMonth[] {
  const out: VcpPlanMonth[] = []
  for (let i = 0; i < count; i++) out.push(addPlanMonths(start, i))
  return out
}

/** Last calendar day of the month `projectionMonths − 1` after start (`YYYY-MM-DD`). */
export function derivePlanEndDate(
  startDate: string,
  projectionMonths: 12 | 24 | 36 | 60,
): string {
  const start = planMonthFromStartDate(startDate)
  if (start == null) {
    throw new Error(`startDate must be YYYY-MM-01, got ${startDate}`)
  }
  const end = addPlanMonths(start, projectionMonths - 1)
  const lastDay = new Date(Date.UTC(end.year, end.month, 0)).getUTCDate()
  return `${monthKey(end)}-${String(lastDay).padStart(2, '0')}`
}

/**
 * Current Central calendar month (1–12), the same boundary as planner trailing windows.
 * `timeZone` is {@link PLANNER_REFERENCE_TIME_ZONE}, not the viewer's zone and not UTC.
 */
export function currentPlanMonth(asOf: Date = new Date()): VcpPlanMonth {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: PLANNER_REFERENCE_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
    })
      .formatToParts(asOf)
      .map((p) => [p.type, p.value]),
  )
  return {
    year: Number.parseInt(parts.year ?? '0', 10),
    month: Number.parseInt(parts.month ?? '0', 10),
  }
}

/** Inclusive last completed Central calendar month. */
export function lastCompletedPlanMonth(asOf: Date = new Date()): VcpPlanMonth {
  return addPlanMonths(currentPlanMonth(asOf), -1)
}

export function isCompletedPlanMonth(m: VcpPlanMonth, asOf: Date = new Date()): boolean {
  return comparePlanMonths(m, currentPlanMonth(asOf)) < 0
}

export function clampViewMonths(
  stored: 12 | 24 | 36 | 60,
  override?: 12 | 24 | 36 | 60,
): 12 | 24 | 36 | 60 {
  if (override == null) return stored
  return override < stored ? override : stored
}

export function formatPlanMonthLabel(m: VcpPlanMonth): string {
  const d = new Date(Date.UTC(m.year, m.month - 1, 1))
  return new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d,
  )
}
