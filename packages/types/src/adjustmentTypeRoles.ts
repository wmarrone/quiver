export interface AdjustmentTypeRoleDefinition {
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Roles a person can store on an adjustment type. Other is the residual
 * bucket, not a role a person assigns.
 */
export const ADJUSTMENT_TYPE_ROLES: readonly AdjustmentTypeRoleDefinition[] = [
  {
    key: 'price_concession',
    name: 'Price concession',
    description: 'A reduction the practice treats as a price concession.',
  },
  {
    key: 'write_off',
    name: 'Write-off',
    description: 'An amount written off, including an unpaid balance.',
  },
  {
    key: 'negotiated_rate',
    name: 'Negotiated rate',
    description: 'A contractual or negotiated-rate reduction.',
  },
] as const

export type AdjustmentTypeRole = (typeof ADJUSTMENT_TYPE_ROLES)[number]['key']

export const ADJUSTMENT_TYPE_ROLE_BY_KEY: ReadonlyMap<string, AdjustmentTypeRoleDefinition> =
  new Map(ADJUSTMENT_TYPE_ROLES.map((role) => [role.key, role]))

export function isAdjustmentTypeRole(value: string): value is AdjustmentTypeRole {
  return ADJUSTMENT_TYPE_ROLE_BY_KEY.has(value)
}

/** Stored roles plus the residual bucket. One source for both. */
export const ADJUSTMENT_BUCKET_KEYS = [
  ...ADJUSTMENT_TYPE_ROLES.map((role) => role.key),
  'other',
] as const

export type AdjustmentBucketKey = (typeof ADJUSTMENT_BUCKET_KEYS)[number]

/** Four amount fields, in cents. */
export type AdjustmentBuckets = Record<AdjustmentBucketKey, number>

export function emptyAdjustmentBuckets(): AdjustmentBuckets {
  return {
    price_concession: 0,
    write_off: 0,
    negotiated_rate: 0,
    other: 0,
  }
}

export function addAdjustmentBuckets(
  left: AdjustmentBuckets,
  right: AdjustmentBuckets,
): AdjustmentBuckets {
  const out = emptyAdjustmentBuckets()
  for (const key of ADJUSTMENT_BUCKET_KEYS) out[key] = left[key] + right[key]
  return out
}

/**
 * Window-total bucket cents on planner primitives. Revenue buckets are a
 * per-month series, not a window scalar.
 */
export const PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS = [
  'atpPriceConcessionCents',
  'atpWriteOffCents',
  'atpNegotiatedRateCents',
  'atpOtherCents',
  'atpPrivatePriceConcessionCents',
  'atpPrivateWriteOffCents',
  'atpPrivateNegotiatedRateCents',
  'atpPrivateOtherCents',
  'tpaFitPriceConcessionCents',
  'tpaFitWriteOffCents',
  'tpaFitNegotiatedRateCents',
  'tpaFitOtherCents',
  'tpaAddlPriceConcessionCents',
  'tpaAddlWriteOffCents',
  'tpaAddlNegotiatedRateCents',
  'tpaAddlOtherCents',
] as const

export type PlannerAdjustmentBucketScalarKey =
  (typeof PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS)[number]

export const REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS = [
  'revenuePriceConcessionCentsSeries',
  'revenueWriteOffCentsSeries',
  'revenueNegotiatedRateCentsSeries',
  'revenueOtherCentsSeries',
] as const

export type RevenueAdjustmentBucketSeriesKey =
  (typeof REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS)[number]

/** One stored month. Revenue per hour reuses the revenue-cents buckets. */
export const HISTORY_ADJUSTMENT_BUCKET_SCALAR_KEYS = [
  'revenuePriceConcessionCents',
  'revenueWriteOffCents',
  'revenueNegotiatedRateCents',
  'revenueOtherCents',
  ...PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS,
] as const

export type HistoryAdjustmentBucketScalarKey =
  (typeof HISTORY_ADJUSTMENT_BUCKET_SCALAR_KEYS)[number]

const BUCKET_FIELD: Record<AdjustmentBucketKey, string> = {
  price_concession: 'PriceConcessionCents',
  write_off: 'WriteOffCents',
  negotiated_rate: 'NegotiatedRateCents',
  other: 'OtherCents',
}

export function plannerBucketScalarKey(
  figure: 'atp' | 'atpPrivate' | 'tpaFit' | 'tpaAddl',
  bucket: AdjustmentBucketKey,
): PlannerAdjustmentBucketScalarKey {
  return `${figure}${BUCKET_FIELD[bucket]}` as PlannerAdjustmentBucketScalarKey
}

export function revenueBucketSeriesKey(
  bucket: AdjustmentBucketKey,
): RevenueAdjustmentBucketSeriesKey {
  return `revenue${BUCKET_FIELD[bucket]}Series` as RevenueAdjustmentBucketSeriesKey
}

export function historyRevenueBucketKey(
  bucket: AdjustmentBucketKey,
): HistoryAdjustmentBucketScalarKey {
  return `revenue${BUCKET_FIELD[bucket]}` as HistoryAdjustmentBucketScalarKey
}
