import type { AdjustmentBuckets, AdjustmentTypeRole } from '../adjustmentTypeRoles.js'

export type CdrAdjustmentTypeMappingRow = {
  adjustmentType: string
  role: AdjustmentTypeRole | null
  slug: string | null
  rowCount: number
  totalAmountCents: number
  /** `YYYY-MM` of the latest adjusted_at for the type, or null. */
  lastSeenMonth: string | null
  /** Plain-text sample. Null when examples are not allowed. */
  example: string | null
}

export type CdrAdjustmentTypeMappingListResponse = {
  rows: readonly CdrAdjustmentTypeMappingRow[]
  mappedCount: number
  totalCount: number
  unmappedCount: number
  unmappedAmountCents: number
  noTypeCount: number
  noTypeAmountCents: number
  /** Distinct types currently in Other, with typeless rows counting as one type. */
  otherTypeCount: number
  currentRevision: number
  recomputedRevision: number
  /** Set when the mapping was saved and the follow-up list read failed. */
  listUnavailable?: boolean
}

export type PutCdrAdjustmentTypeMappingRequest = {
  adjustmentType: string
  role: AdjustmentTypeRole
}

export type AdjustmentBreakdownBlock = {
  priceConcessionCents: number
  writeOffCents: number
  negotiatedRateCents: number
  otherCents: number
}

export function adjustmentBreakdownBlock(buckets: AdjustmentBuckets): AdjustmentBreakdownBlock {
  return {
    priceConcessionCents: buckets.price_concession,
    writeOffCents: buckets.write_off,
    negotiatedRateCents: buckets.negotiated_rate,
    otherCents: buckets.other,
  }
}
