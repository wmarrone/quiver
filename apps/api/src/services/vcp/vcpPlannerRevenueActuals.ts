import type { DataSource } from 'typeorm'
import {
  emptyAdjustmentBuckets,
  addAdjustmentBuckets,
  type VcpRevenueMonthlySnapshot,
  type AdjustmentBuckets,
} from '@quiver/types'
import {
  queryRevenueByLocationMonthly,
  type VcpPlannerRevenueParams,
} from '../metrics/revenueByLocationMonth'
import { eachMonthInWindow, utcMonthPeriodDates } from './vcpTrailingWindow'

export type VcpPlannerRevenueActuals = {
  revenueCents: number
  revenueActual: number
  revenueMonthlySeries: VcpRevenueMonthlySnapshot[]
}

export function revenueActualFromCents(revenueCents: number): number {
  return Math.round(revenueCents / 100)
}

/**
 * Single grouped query for the whole trailing window (location grain rolled up to
 * practice), then map onto each month (zero-filling gaps).
 */
export async function queryRevenueMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<VcpRevenueMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  if (params.orgIds.length === 0 || months.length === 0) {
    return months.map(({ year, month }) => {
      const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
      return {
        periodStart,
        periodEnd,
        revenueCents: 0,
        revenue: 0,
        adjustmentBuckets: emptyAdjustmentBuckets(),
      }
    })
  }

  const locationRows = (await queryRevenueByLocationMonthly(dataSource, params)).rows
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scopedRows = locationRows.filter((row) => idSet == null || idSet.has(row.locationId))

  const byMonth = new Map<string, { cents: number; buckets: AdjustmentBuckets }>()
  for (const row of scopedRows) {
    const key = `${row.year}-${row.month}`
    const existing = byMonth.get(key) ?? { cents: 0, buckets: emptyAdjustmentBuckets() }
    existing.cents += row.revenueCents
    existing.buckets = addAdjustmentBuckets(existing.buckets, row.buckets)
    byMonth.set(key, existing)
  }

  return months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    const cell = byMonth.get(`${year}-${month + 1}`)
    const revenueCents = cell?.cents ?? 0
    return {
      periodStart,
      periodEnd,
      revenueCents,
      revenue: revenueActualFromCents(revenueCents),
      adjustmentBuckets: cell?.buckets ?? emptyAdjustmentBuckets(),
    }
  })
}

export async function queryVcpPlannerRevenueActuals(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<VcpPlannerRevenueActuals> {
  const revenueMonthlySeries = await queryRevenueMonthlySeries(dataSource, params)
  const revenueCents = revenueMonthlySeries.reduce((sum, point) => sum + point.revenueCents, 0)

  return {
    revenueCents,
    revenueActual: revenueActualFromCents(revenueCents),
    revenueMonthlySeries,
  }
}
