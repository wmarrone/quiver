import type { FinancialDailyMoneyRow } from '@quiver/types'
import type { FinancialCatalog } from './financialCatalog'
import { centsString } from './financialCents'
import {
  calendarDateInZone,
  FINANCIAL_FALLBACK_TIME_ZONE,
  utcCalendarDate,
  wallPartsInZone,
} from './locationMonthWindow'

export type LocationInstantCents = {
  locationId: number
  instant: Date
  cents: number
  unverifiedCents?: number
  /** Suno date stamps use the UTC calendar date; visit instants use location wall date. */
  dayMode?: 'instant' | 'civil'
}

export type LocationDayFold = {
  byLocation: Map<number, number>
  byLocationUnverified: Map<number, number>
  byDay: Map<string, number>
  byDayUnverified: Map<string, number>
}

export function headingTimeZone(catalog: FinancialCatalog): string {
  const attributed = catalog.locations.filter((l) => !l.unattributed)
  if (attributed.length === 0) return FINANCIAL_FALLBACK_TIME_ZONE
  const first = attributed[0]?.timeZone
  if (first == null) return FINANCIAL_FALLBACK_TIME_ZONE
  if (attributed.every((l) => l.timeZone === first)) return first
  return FINANCIAL_FALLBACK_TIME_ZONE
}

export function calendarDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function foldLocationInstantCents(
  rows: readonly LocationInstantCents[],
  catalog: FinancialCatalog,
): LocationDayFold {
  const byLocation = new Map<number, number>()
  const byLocationUnverified = new Map<number, number>()
  const byDay = new Map<string, number>()
  const byDayUnverified = new Map<string, number>()
  for (const row of rows) {
    const window = catalog.windowById.get(row.locationId)
    if (window == null) continue
    const date =
      row.dayMode === 'civil'
        ? utcCalendarDate(row.instant)
        : calendarDateInZone(row.instant, window.timeZone)
    byLocation.set(row.locationId, (byLocation.get(row.locationId) ?? 0) + row.cents)
    byDay.set(date, (byDay.get(date) ?? 0) + row.cents)
    if (row.unverifiedCents != null && row.unverifiedCents !== 0) {
      byLocationUnverified.set(
        row.locationId,
        (byLocationUnverified.get(row.locationId) ?? 0) + row.unverifiedCents,
      )
      byDayUnverified.set(date, (byDayUnverified.get(date) ?? 0) + row.unverifiedCents)
    }
  }
  return { byLocation, byLocationUnverified, byDay, byDayUnverified }
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function assembleFinancialDailySeries(opts: {
  year: number
  month: number
  asOf: Date
  headingTimeZone: string
  invoiced: Map<string, number>
  delivered: Map<string, number>
  unverified: Map<string, number>
  collected: Map<string, number>
  adjustment: Map<string, number>
}): FinancialDailyMoneyRow[] {
  const wall = wallPartsInZone(opts.asOf, opts.headingTimeZone)
  const lastInMonth = calendarDaysInMonth(opts.year, opts.month)
  const lastFillDay =
    wall.year === opts.year && wall.month === opts.month
      ? Math.min(wall.day, lastInMonth)
      : lastInMonth

  const dates = new Set<string>()
  for (let day = 1; day <= lastFillDay; day++) {
    dates.add(isoDate(opts.year, opts.month, day))
  }
  for (const map of [
    opts.invoiced,
    opts.delivered,
    opts.unverified,
    opts.collected,
    opts.adjustment,
  ]) {
    for (const date of map.keys()) {
      dates.add(date)
    }
  }

  return [...dates].sort().map((date) => ({
    date,
    invoicedCents: centsString(opts.invoiced.get(date) ?? 0),
    deliveredCents: centsString(opts.delivered.get(date) ?? 0),
    deliveredUnverifiedCents: centsString(opts.unverified.get(date) ?? 0),
    collectedCents: centsString(opts.collected.get(date) ?? 0),
    adjustmentCents: centsString(opts.adjustment.get(date) ?? 0),
  }))
}
