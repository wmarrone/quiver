import type { DataSource } from 'typeorm'
import { queryEarliestActivityByLocation } from '../metrics/earliestActivityMonth'
import type { CalendarMonth } from '../rpt/rptProviderHoursService'
import { oldestStaleKpiMonth } from './oldestStaleKpiMonth'

/** New history stops here. A version bump is not clamped to this. */
export const KPI_HISTORY_MAX_BACKFILL_MONTHS = 84

export type KpiHistoryWindow = { from: CalendarMonth; widened: boolean }

function compare(left: CalendarMonth, right: CalendarMonth): number {
  return left.year * 12 + left.month - (right.year * 12 + right.month)
}

function later(left: CalendarMonth, right: CalendarMonth): CalendarMonth {
  return compare(left, right) >= 0 ? left : right
}

function shift(month: CalendarMonth, delta: number): CalendarMonth {
  const index = month.year * 12 + (month.month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function asMonth(year: unknown, month: unknown): CalendarMonth | null {
  const y = Number(year)
  const m = Number(month)
  if (!Number.isInteger(y) || !Number.isInteger(m) || m < 1 || m > 12) return null
  return { year: y, month: m }
}

function monthFromKey(value: unknown): CalendarMonth | null {
  const key = Number(value)
  if (!Number.isInteger(key)) return null
  return asMonth(Math.floor(key / 100), key % 100)
}

/** First month with a visit, invoice, delivery, return, exchange, payment, adjustment, or hours row. */
export async function earliestActivityByLocation(
  dataSource: DataSource,
  orgId: number,
): Promise<Map<number, CalendarMonth>> {
  return queryEarliestActivityByLocation(dataSource, orgId)
}

async function activeLocationIds(dataSource: DataSource, orgId: number): Promise<Set<number>> {
  const rows = await dataSource.query<Array<{ id: unknown }>>(
    `SELECT id FROM location WHERE org_id = ? AND deactivated_at IS NULL`,
    [orgId],
  )
  const ids = new Set<number>()
  for (const row of rows) {
    const id = Number(row.id)
    if (Number.isInteger(id) && id > 0) ids.add(id)
  }
  ids.add(0)
  return ids
}

async function earliestStoredByLocation(
  dataSource: DataSource,
  orgId: number,
): Promise<Map<number, CalendarMonth>> {
  const rows = await dataSource.query<Array<{ locationId: unknown; ymKey: unknown }>>(
    `SELECT location_id AS locationId, MIN(year * 100 + month) AS ymKey
       FROM rpt_org_location_monthly_kpi_snapshot
      WHERE org_id = ? AND location_id >= 0
      GROUP BY location_id`,
    [orgId],
  )
  const out = new Map<number, CalendarMonth>()
  for (const row of rows) {
    const month = monthFromKey(row.ymKey)
    const locationId = Number(row.locationId)
    if (month == null || !Number.isInteger(locationId)) continue
    out.set(locationId, month)
  }
  return out
}

/**
 * Widen `from` only. Call this where the window is first chosen
 * (nightly precompute, and enqueue when the caller did not pass `from`).
 * The queued handler and the writer take the resulting range as final.
 */
export async function resolveKpiHistoryWindow(
  dataSource: DataSource,
  orgId: number,
  trailingFrom: CalendarMonth,
  to: CalendarMonth,
  versions?: { computation: number; definition: number },
): Promise<KpiHistoryWindow> {
  let from = trailingFrom
  const stale = await oldestStaleKpiMonth(dataSource, orgId, versions)
  if (stale != null && compare(stale, from) < 0) from = stale

  const floor = shift(to, -(KPI_HISTORY_MAX_BACKFILL_MONTHS - 1))
  const [active, activity, stored] = await Promise.all([
    activeLocationIds(dataSource, orgId),
    earliestActivityByLocation(dataSource, orgId),
    earliestStoredByLocation(dataSource, orgId),
  ])
  for (const locationId of active) {
    const first = activity.get(locationId)
    if (first == null) continue
    const target = later(first, floor)
    const earliest = stored.get(locationId)
    const needsBackfill = earliest == null || compare(earliest, target) > 0
    if (needsBackfill && compare(target, from) < 0) from = target
  }
  return { from, widened: compare(from, trailingFrom) < 0 }
}
