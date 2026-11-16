import type { DataSource } from 'typeorm'
import { addAdjustmentBuckets, emptyAdjustmentBuckets, type AdjustmentBuckets } from '@quiver/types'
import {
  queryAtpSharesByLocation,
  type AtpLocationShare,
  type VcpPlannerInvoiceWindowParams,
} from '../metrics/deliveredEvents'

export type VcpPlannerAverageTransactionPriceActuals = {
  /** Blended ATP across qualifying delivered HAID share (private + TPA). */
  averageTransactionPriceActual: number | null
  /** ATP for non-managed-care HAID share only. */
  privateAverageTransactionPriceActual: number | null
  atpBuckets: AdjustmentBuckets
  privateAtpBuckets: AdjustmentBuckets
}

export type AtpLocationRow = AtpLocationShare

/** Whole dollars. Null when the pooled delivered share is not positive. */
export function computeAverageTransactionPriceActual(
  weightedCents: number,
  shareSum: number,
): number | null {
  if (!(shareSum > 0)) return null
  return Math.round(weightedCents / shareSum / 100)
}

/**
 * Location-grained ATP numerators and share denominators.
 * Practice ATP is the pooled ratio, not an average of averages.
 */
export async function queryAverageTransactionPriceByLocation(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<AtpLocationRow[]> {
  return queryAtpSharesByLocation(dataSource, params)
}

export async function queryVcpPlannerAverageTransactionPriceActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerAverageTransactionPriceActuals> {
  const byLocation = await queryAverageTransactionPriceByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))
  const weightedCents = scoped.reduce((sum, row) => sum + row.weightedCents, 0)
  const shareSum = scoped.reduce((sum, row) => sum + row.shareSum, 0)
  const privateWeightedCents = scoped.reduce((sum, row) => sum + row.privateWeightedCents, 0)
  const privateShareSum = scoped.reduce((sum, row) => sum + row.privateShareSum, 0)
  return {
    averageTransactionPriceActual: computeAverageTransactionPriceActual(weightedCents, shareSum),
    privateAverageTransactionPriceActual: computeAverageTransactionPriceActual(
      privateWeightedCents,
      privateShareSum,
    ),
    atpBuckets: scoped.reduce(
      (sum, row) => addAdjustmentBuckets(sum, row.buckets),
      emptyAdjustmentBuckets(),
    ),
    privateAtpBuckets: scoped.reduce(
      (sum, row) => addAdjustmentBuckets(sum, row.privateBuckets),
      emptyAdjustmentBuckets(),
    ),
  }
}
