import type { VcpActualsHorizon } from '@quiver/types'

export type TrailingMonthWindow = {
  startInclusive: Date
  endInclusive: Date
  endExclusive: Date
  periodStart: string
  periodEnd: string
}

export type UtcMonth = {
  year: number
  /** 0-based UTC month index (January = 0). */
  month: number
}

function isoDateUtc(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** Last UTC calendar day of the month before `asOf`. */
export function lastCompletedMonthEnd(asOf: Date = new Date()): Date {
  const y = asOf.getUTCFullYear()
  const m = asOf.getUTCMonth()
  return new Date(Date.UTC(y, m, 0, 23, 59, 59, 999))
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
    periodStart: isoDateUtc(startInclusive),
    periodEnd: isoDateUtc(endInclusive),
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

/** 18 calendar months inclusive of the snapshot month, ending at month end. */
export function activeDatabaseLookbackRange(
  snapshotYear: number,
  snapshotMonth: number,
): { lookbackStart: Date; lookbackEndExclusive: Date } {
  const lookbackStart = new Date(Date.UTC(snapshotYear, snapshotMonth - 17, 1, 0, 0, 0, 0))
  const lookbackEndExclusive = new Date(Date.UTC(snapshotYear, snapshotMonth + 1, 1, 0, 0, 0, 0))
  return { lookbackStart, lookbackEndExclusive }
}
