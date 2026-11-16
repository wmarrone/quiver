import type { DataSource } from 'typeorm'
import { UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import type { TrailingMonthWindow } from '../vcp/vcpTrailingWindow'
import { queryDeliveredByLocationMonth } from './deliveredEvents'
import { emptyAdjustmentBuckets, addAdjustmentBuckets, type AdjustmentBuckets } from '@quiver/types'
import { queryNettedAdjustmentsByLocationMonth } from './priceConcessions'

export type VcpPlannerRevenueParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type RevenueLocationMonthRow = {
  year: number
  /** Calendar month 1–12. */
  month: number
  locationId: number
  revenueCents: number
  privateCents: number
  tpaCents: number
  /** Amount deducted that month. Sums to gross delivered minus net revenue. */
  buckets: AdjustmentBuckets
}

export type RevenueMonthResult = {
  rows: RevenueLocationMonthRow[]
  nullLinkCount: number
}

/**
 * Delivered revenue by location and month: delivery events, return events, and
 * price concessions posted in the month. Private is the remainder after TPA.
 */
export async function queryRevenueByLocationMonthly(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<RevenueMonthResult> {
  const delivered = await queryDeliveredByLocationMonth(dataSource, params)
  const concessions = await queryNettedAdjustmentsByLocationMonth(dataSource, params)
  const byKey = new Map<string, RevenueLocationMonthRow>()
  const put = (row: RevenueLocationMonthRow) => {
    const key = `${row.year}-${row.month}-${row.locationId}`
    const existing = byKey.get(key)
    if (existing == null) byKey.set(key, { ...row, buckets: { ...row.buckets } })
    else {
      existing.revenueCents += row.revenueCents
      existing.privateCents += row.privateCents
      existing.tpaCents += row.tpaCents
      existing.buckets = addAdjustmentBuckets(existing.buckets, row.buckets)
    }
  }
  for (const row of delivered) {
    const privateCents = row.netCents - row.tpaNetCents
    put({
      year: row.year,
      month: row.month,
      locationId: row.locationId || UNATTRIBUTED_LOCATION_ID,
      revenueCents: row.netCents,
      privateCents,
      tpaCents: row.tpaNetCents,
      buckets: emptyAdjustmentBuckets(),
    })
  }
  for (const row of concessions.rows) {
    put({
      year: row.year,
      month: row.month,
      locationId: row.locationId,
      revenueCents: row.cents,
      privateCents: row.privateCents,
      tpaCents: row.tpaCents,
      buckets: row.buckets,
    })
  }
  return { rows: [...byKey.values()], nullLinkCount: concessions.nullLinkCount }
}
