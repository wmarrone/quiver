import {
  currentPlanMonth,
  PLANNER_REFERENCE_TIME_ZONE,
  type VcpActualsHorizon,
} from '@quiver/types'
import { wallPartsInZone } from '../time/civilDate'

/**
 * Completed-month boundary shared by snapshot write and live read.
 * Month identity comes from `currentPlanMonth`, which uses
 * `PLANNER_REFERENCE_TIME_ZONE` in `@quiver/types`. That zone stays
 * independent of the null-location fallback, so changing the fallback
 * cannot move planner month keys.
 */

export type TrailingMonthWindow = {
  startInclusive: Date
  endInclusive: Date
  endExclusive: Date
  /** YYYY-MM-DD calendar date start, inclusive. Visit and cohort filters use this. */
  startDateInclusive: string
  /** YYYY-MM-DD calendar date end, exclusive. */
  endDateExclusive: string
  periodStart: string
  periodEnd: string
  /**
   * YYYY-MM-DD calendar date, exclusive: the day after the as-of date in the planner reference zone.
   * A sale counts toward a follow-up window only before this day, so a figure read on an
   * earlier day never sees a later sale.
   */
  salesThroughDateExclusive: string
}

export type UtcMonth = {
  year: number
  /** 0-based UTC month index (January = 0). */
  month: number
}

export function isoDateUtc(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/**
 * Wall year/month (month 1–12) of `asOf` in the platform reference zone.
 * Snapshot write and live read must share this so month keys cannot drift.
 */
export function referenceWallMonth(asOf: Date = new Date()): { year: number; month: number } {
  return currentPlanMonth(asOf)
}

/** Last calendar day of the month before `asOf` in America/Chicago. */
export function lastCompletedMonthEnd(asOf: Date = new Date()): Date {
  const { year, month } = referenceWallMonth(asOf)
  return new Date(Date.UTC(year, month - 1, 0, 23, 59, 59, 999))
}

export function salesThroughDateExclusive(asOf: Date = new Date()): string {
  const wall = wallPartsInZone(asOf, PLANNER_REFERENCE_TIME_ZONE)
  return isoDateUtc(new Date(Date.UTC(wall.year, wall.month - 1, wall.day + 1)))
}

export function trailingMonthWindow(horizon: VcpActualsHorizon, asOf?: Date): TrailingMonthWindow {
  const endInclusive = lastCompletedMonthEnd(asOf)
  const monthCount = horizon === 'T3' ? 3 : 12
  const endYear = endInclusive.getUTCFullYear()
  const endMonth = endInclusive.getUTCMonth()
  const startInclusive = new Date(Date.UTC(endYear, endMonth - (monthCount - 1), 1, 0, 0, 0, 0))
  const endExclusive = new Date(Date.UTC(endYear, endMonth + 1, 1, 0, 0, 0, 0))
  return {
    startInclusive,
    endInclusive,
    endExclusive,
    startDateInclusive: isoDateUtc(startInclusive),
    endDateExclusive: isoDateUtc(endExclusive),
    periodStart: isoDateUtc(startInclusive),
    periodEnd: isoDateUtc(endInclusive),
    salesThroughDateExclusive: salesThroughDateExclusive(asOf),
  }
}

/** Ordered UTC calendar months from `window.startInclusive` through `window.endInclusive`. */
export function eachMonthInWindow(window: TrailingMonthWindow): UtcMonth[] {
  const results: UtcMonth[] = []
  let year = window.startInclusive.getUTCFullYear()
  let month = window.startInclusive.getUTCMonth()
  const endYear = window.endInclusive.getUTCFullYear()
  const endMonth = window.endInclusive.getUTCMonth()

  while (year < endYear || (year === endYear && month <= endMonth)) {
    results.push({ year, month })
    month++
    if (month > 11) {
      month = 0
      year++
    }
  }

  return results
}

/** UTC calendar month bounds as YYYY-MM-DD strings. */
export function utcMonthPeriodDates(
  year: number,
  month: number,
): { periodStart: string; periodEnd: string } {
  const periodStart = isoDateUtc(new Date(Date.UTC(year, month, 1, 0, 0, 0, 0)))
  const periodEnd = isoDateUtc(new Date(Date.UTC(year, month + 1, 0, 0, 0, 0, 0)))
  return { periodStart, periodEnd }
}

/** 18 calendar months inclusive of the snapshot month, as YYYY-MM-DD bounds. */
export function activeDatabaseLookbackRange(
  snapshotYear: number,
  snapshotMonth: number,
): { lookbackStart: string; lookbackEndExclusive: string } {
  const lookbackStart = isoDateUtc(new Date(Date.UTC(snapshotYear, snapshotMonth - 17, 1)))
  const lookbackEndExclusive = isoDateUtc(new Date(Date.UTC(snapshotYear, snapshotMonth + 1, 1)))
  return { lookbackStart, lookbackEndExclusive }
}
