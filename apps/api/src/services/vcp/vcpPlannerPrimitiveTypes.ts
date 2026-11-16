import {
  PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS,
  REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS,
  type PlannerAdjustmentBucketScalarKey,
  type RevenueAdjustmentBucketSeriesKey,
} from '@quiver/types'

/**
 * Additive per-metric primitives for one (orgIds, window[, location]) slice.
 *
 * Every field is either an additive numerator/denominator/count or a per-month
 * additive series aligned to `monthKeys`. Ratios are derived at assemble time.
 */
export type PlannerPrimitives = {
  /** Calendar `YYYY-M` (1-based month) keys aligned to every series array. */
  monthKeys: string[]

  revenueCents: number
  revenueCentsSeries: number[]

  totalUnits: number
  tpaUnits: number

  /** Sum of net price times delivered share. Float. */
  atpWeightedCents: number
  /** Sum of delivered shares. Float. ATP is null when this is <= 0. */
  atpShareSum: number
  atpPrivateWeightedCents: number
  atpPrivateShareSum: number

  tpaFitCents: number
  tpaFitCount: number
  tpaAddlCents: number

  hoursSeries: number[]

  usedMinutes: number
  usedMinutesSeries: number[]

  existingMinutes: number
  existingPatients: number
  newHelpedMinutes: number
  newHelpedPatients: number
  newNotHelpedMinutes: number
  newNotHelpedPatients: number
  tpaHelpedMinutes: number
  tpaHelpedPatients: number

  newPatientCount: number
  repurchaseOppCount: number
  newCohortSeries: number[]
  repurchaseCohortSeries: number[]

  activeSeries: number[]
  declineFellOutSeries: number[]
  declinePriorActiveSeries: number[]

  closeNewPatientCount: number
  closeClosedCount: number
  channelNewTpaCount: number
  channelNewPrivateCount: number
  channelBookedTpaSoldPrivateCount: number
  channelBookedPrivateSoldTpaCount: number
  channelBookedTpaClosedCount: number
  channelPrivateSeries: number[]
  channelTpaSeries: number[]
  repurchaseRateOppCount: number
  repurchasedCount: number
  tnsCount: number
  oppScheduledCount: number
  oppScheduledCompletedCount: number
  opportunityCount: number
  oppScheduledSeries: number[]
  opportunitySeries: number[]

  testApptScheduledCount: number
  testApptKeptCount: number
  testApptNoShowCount: number
  testApptCanceledCount: number

  opportunisticOppCount: number
  opportunisticOppClosedCount: number

  closeReversalNewCount: number
  closeReversalOpportunisticCount: number
  closeReversalRepurchaseCount: number
  closeReversalBookedTpaCount: number
  closeReversalBookedTpaBilledPrivateCount: number
  closeReversalBookedPrivateBilledTpaCount: number
  /** In-scope price-concession adjustments with no line link. Not in the API response. */
  adjustmentNullLinkCount: number

  atpPriceConcessionCents: number
  atpWriteOffCents: number
  atpNegotiatedRateCents: number
  atpOtherCents: number
  atpPrivatePriceConcessionCents: number
  atpPrivateWriteOffCents: number
  atpPrivateNegotiatedRateCents: number
  atpPrivateOtherCents: number
  tpaFitPriceConcessionCents: number
  tpaFitWriteOffCents: number
  tpaFitNegotiatedRateCents: number
  tpaFitOtherCents: number
  tpaAddlPriceConcessionCents: number
  tpaAddlWriteOffCents: number
  tpaAddlNegotiatedRateCents: number
  tpaAddlOtherCents: number

  revenuePriceConcessionCentsSeries: number[]
  revenueWriteOffCentsSeries: number[]
  revenueNegotiatedRateCentsSeries: number[]
  revenueOtherCentsSeries: number[]
}

function zeroBucketScalars(): Record<PlannerAdjustmentBucketScalarKey, number> {
  return Object.fromEntries(PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS.map((key) => [key, 0])) as Record<
    PlannerAdjustmentBucketScalarKey,
    number
  >
}

function zeroBucketSeries(length: number): Record<RevenueAdjustmentBucketSeriesKey, number[]> {
  return Object.fromEntries(
    REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS.map((key) => [key, zeros(length)]),
  ) as Record<RevenueAdjustmentBucketSeriesKey, number[]>
}

function sumBucketScalars(
  left: PlannerPrimitives,
  right: PlannerPrimitives,
): Record<PlannerAdjustmentBucketScalarKey, number> {
  return Object.fromEntries(
    PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS.map((key) => [key, left[key] + right[key]]),
  ) as Record<PlannerAdjustmentBucketScalarKey, number>
}

function sumBucketSeries(
  left: PlannerPrimitives,
  right: PlannerPrimitives,
): Record<RevenueAdjustmentBucketSeriesKey, number[]> {
  return Object.fromEntries(
    REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS.map((key) => [key, addSeries(left[key], right[key])]),
  ) as Record<RevenueAdjustmentBucketSeriesKey, number[]>
}

function zeros(n: number): number[] {
  return Array.from({ length: n }, () => 0)
}

export function emptyPrimitives(monthKeys: string[]): PlannerPrimitives {
  const n = monthKeys.length
  return {
    monthKeys: [...monthKeys],
    revenueCents: 0,
    revenueCentsSeries: zeros(n),
    totalUnits: 0,
    tpaUnits: 0,
    atpWeightedCents: 0,
    atpShareSum: 0,
    atpPrivateWeightedCents: 0,
    atpPrivateShareSum: 0,
    tpaFitCents: 0,
    tpaFitCount: 0,
    tpaAddlCents: 0,
    hoursSeries: zeros(n),
    usedMinutes: 0,
    usedMinutesSeries: zeros(n),
    existingMinutes: 0,
    existingPatients: 0,
    newHelpedMinutes: 0,
    newHelpedPatients: 0,
    newNotHelpedMinutes: 0,
    newNotHelpedPatients: 0,
    tpaHelpedMinutes: 0,
    tpaHelpedPatients: 0,
    newPatientCount: 0,
    repurchaseOppCount: 0,
    newCohortSeries: zeros(n),
    repurchaseCohortSeries: zeros(n),
    activeSeries: zeros(n),
    declineFellOutSeries: zeros(n),
    declinePriorActiveSeries: zeros(n),
    closeNewPatientCount: 0,
    closeClosedCount: 0,
    channelNewTpaCount: 0,
    channelNewPrivateCount: 0,
    channelBookedTpaSoldPrivateCount: 0,
    channelBookedPrivateSoldTpaCount: 0,
    channelBookedTpaClosedCount: 0,
    channelPrivateSeries: zeros(n),
    channelTpaSeries: zeros(n),
    repurchaseRateOppCount: 0,
    repurchasedCount: 0,
    tnsCount: 0,
    oppScheduledCount: 0,
    oppScheduledCompletedCount: 0,
    opportunityCount: 0,
    oppScheduledSeries: zeros(n),
    opportunitySeries: zeros(n),
    testApptScheduledCount: 0,
    testApptKeptCount: 0,
    testApptNoShowCount: 0,
    testApptCanceledCount: 0,
    opportunisticOppCount: 0,
    opportunisticOppClosedCount: 0,
    closeReversalNewCount: 0,
    closeReversalOpportunisticCount: 0,
    closeReversalRepurchaseCount: 0,
    closeReversalBookedTpaCount: 0,
    closeReversalBookedTpaBilledPrivateCount: 0,
    closeReversalBookedPrivateBilledTpaCount: 0,
    adjustmentNullLinkCount: 0,
    ...zeroBucketScalars(),
    ...zeroBucketSeries(n),
  }
}

/** True when any additive scalar or per-month series cell is non-zero. */
export function primitivesHaveActivity(p: PlannerPrimitives): boolean {
  if (p.revenueCents !== 0) return true
  if (p.totalUnits !== 0) return true
  if (p.tpaUnits !== 0) return true
  if (p.atpShareSum !== 0) return true
  if (p.atpPrivateShareSum !== 0) return true
  if (p.tpaFitCount !== 0) return true
  if (p.usedMinutes !== 0) return true
  if (p.existingPatients !== 0) return true
  if (p.newHelpedPatients !== 0) return true
  if (p.newNotHelpedPatients !== 0) return true
  if (p.tpaHelpedPatients !== 0) return true
  if (p.newPatientCount !== 0) return true
  if (p.repurchaseOppCount !== 0) return true
  if (p.closeNewPatientCount !== 0) return true
  if (p.closeClosedCount !== 0) return true
  if (p.repurchasedCount !== 0) return true
  if (p.tnsCount !== 0) return true
  if (p.oppScheduledCount !== 0) return true
  if (p.oppScheduledCompletedCount !== 0) return true
  if (p.opportunityCount !== 0) return true
  if (p.testApptScheduledCount !== 0) return true
  if (p.testApptKeptCount !== 0) return true
  if (p.testApptNoShowCount !== 0) return true
  if (p.testApptCanceledCount !== 0) return true
  if (p.opportunisticOppCount !== 0) return true
  if (p.opportunisticOppClosedCount !== 0) return true
  if (p.closeReversalNewCount !== 0) return true
  if (p.closeReversalOpportunisticCount !== 0) return true
  if (p.closeReversalRepurchaseCount !== 0) return true
  if (p.closeReversalBookedTpaCount !== 0) return true
  if (p.closeReversalBookedTpaBilledPrivateCount !== 0) return true
  if (p.closeReversalBookedPrivateBilledTpaCount !== 0) return true
  if (p.adjustmentNullLinkCount !== 0) return true
  for (const key of PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS) {
    if (p[key] !== 0) return true
  }

  const seriesKeys = [
    'revenueCentsSeries',
    'hoursSeries',
    'usedMinutesSeries',
    'newCohortSeries',
    'repurchaseCohortSeries',
    'activeSeries',
    'declineFellOutSeries',
    'declinePriorActiveSeries',
    'channelPrivateSeries',
    'channelTpaSeries',
    'oppScheduledSeries',
    'opportunitySeries',
    ...REVENUE_ADJUSTMENT_BUCKET_SERIES_KEYS,
  ] as const satisfies readonly (keyof PlannerPrimitives)[]

  for (const key of seriesKeys) {
    const series = p[key]
    if (Array.isArray(series) && series.some((v) => v !== 0)) return true
  }

  return false
}

function addSeries(a: number[], b: number[]): number[] {
  return a.map((value, i) => value + (b[i] ?? 0))
}

/** Field-wise sum of two same-window primitive slices (rollup across orgs/locations). */
export function mergePrimitives(a: PlannerPrimitives, b: PlannerPrimitives): PlannerPrimitives {
  if (a.monthKeys.length !== b.monthKeys.length) {
    throw new Error('mergePrimitives: window length mismatch')
  }
  return {
    monthKeys: a.monthKeys,
    revenueCents: a.revenueCents + b.revenueCents,
    revenueCentsSeries: addSeries(a.revenueCentsSeries, b.revenueCentsSeries),
    totalUnits: a.totalUnits + b.totalUnits,
    tpaUnits: a.tpaUnits + b.tpaUnits,
    atpWeightedCents: a.atpWeightedCents + b.atpWeightedCents,
    atpShareSum: a.atpShareSum + b.atpShareSum,
    atpPrivateWeightedCents: a.atpPrivateWeightedCents + b.atpPrivateWeightedCents,
    atpPrivateShareSum: a.atpPrivateShareSum + b.atpPrivateShareSum,
    tpaFitCents: a.tpaFitCents + b.tpaFitCents,
    tpaFitCount: a.tpaFitCount + b.tpaFitCount,
    tpaAddlCents: a.tpaAddlCents + b.tpaAddlCents,
    hoursSeries: addSeries(a.hoursSeries, b.hoursSeries),
    usedMinutes: a.usedMinutes + b.usedMinutes,
    usedMinutesSeries: addSeries(a.usedMinutesSeries, b.usedMinutesSeries),
    existingMinutes: a.existingMinutes + b.existingMinutes,
    existingPatients: a.existingPatients + b.existingPatients,
    newHelpedMinutes: a.newHelpedMinutes + b.newHelpedMinutes,
    newHelpedPatients: a.newHelpedPatients + b.newHelpedPatients,
    newNotHelpedMinutes: a.newNotHelpedMinutes + b.newNotHelpedMinutes,
    newNotHelpedPatients: a.newNotHelpedPatients + b.newNotHelpedPatients,
    tpaHelpedMinutes: a.tpaHelpedMinutes + b.tpaHelpedMinutes,
    tpaHelpedPatients: a.tpaHelpedPatients + b.tpaHelpedPatients,
    newPatientCount: a.newPatientCount + b.newPatientCount,
    repurchaseOppCount: a.repurchaseOppCount + b.repurchaseOppCount,
    newCohortSeries: addSeries(a.newCohortSeries, b.newCohortSeries),
    repurchaseCohortSeries: addSeries(a.repurchaseCohortSeries, b.repurchaseCohortSeries),
    activeSeries: addSeries(a.activeSeries, b.activeSeries),
    declineFellOutSeries: addSeries(a.declineFellOutSeries, b.declineFellOutSeries),
    declinePriorActiveSeries: addSeries(a.declinePriorActiveSeries, b.declinePriorActiveSeries),
    closeNewPatientCount: a.closeNewPatientCount + b.closeNewPatientCount,
    closeClosedCount: a.closeClosedCount + b.closeClosedCount,
    channelNewTpaCount: a.channelNewTpaCount + b.channelNewTpaCount,
    channelNewPrivateCount: a.channelNewPrivateCount + b.channelNewPrivateCount,
    channelBookedTpaSoldPrivateCount:
      a.channelBookedTpaSoldPrivateCount + b.channelBookedTpaSoldPrivateCount,
    channelBookedPrivateSoldTpaCount:
      a.channelBookedPrivateSoldTpaCount + b.channelBookedPrivateSoldTpaCount,
    channelBookedTpaClosedCount: a.channelBookedTpaClosedCount + b.channelBookedTpaClosedCount,
    channelPrivateSeries: addSeries(a.channelPrivateSeries, b.channelPrivateSeries),
    channelTpaSeries: addSeries(a.channelTpaSeries, b.channelTpaSeries),
    repurchaseRateOppCount: a.repurchaseRateOppCount + b.repurchaseRateOppCount,
    repurchasedCount: a.repurchasedCount + b.repurchasedCount,
    tnsCount: a.tnsCount + b.tnsCount,
    oppScheduledCount: a.oppScheduledCount + b.oppScheduledCount,
    oppScheduledCompletedCount: a.oppScheduledCompletedCount + b.oppScheduledCompletedCount,
    opportunityCount: a.opportunityCount + b.opportunityCount,
    oppScheduledSeries: addSeries(a.oppScheduledSeries, b.oppScheduledSeries),
    opportunitySeries: addSeries(a.opportunitySeries, b.opportunitySeries),
    testApptScheduledCount: a.testApptScheduledCount + b.testApptScheduledCount,
    testApptKeptCount: a.testApptKeptCount + b.testApptKeptCount,
    testApptNoShowCount: a.testApptNoShowCount + b.testApptNoShowCount,
    testApptCanceledCount: a.testApptCanceledCount + b.testApptCanceledCount,
    opportunisticOppCount: a.opportunisticOppCount + b.opportunisticOppCount,
    opportunisticOppClosedCount: a.opportunisticOppClosedCount + b.opportunisticOppClosedCount,
    closeReversalNewCount: a.closeReversalNewCount + b.closeReversalNewCount,
    closeReversalOpportunisticCount:
      a.closeReversalOpportunisticCount + b.closeReversalOpportunisticCount,
    closeReversalRepurchaseCount: a.closeReversalRepurchaseCount + b.closeReversalRepurchaseCount,
    closeReversalBookedTpaCount: a.closeReversalBookedTpaCount + b.closeReversalBookedTpaCount,
    closeReversalBookedTpaBilledPrivateCount:
      a.closeReversalBookedTpaBilledPrivateCount + b.closeReversalBookedTpaBilledPrivateCount,
    closeReversalBookedPrivateBilledTpaCount:
      a.closeReversalBookedPrivateBilledTpaCount + b.closeReversalBookedPrivateBilledTpaCount,
    adjustmentNullLinkCount: a.adjustmentNullLinkCount + b.adjustmentNullLinkCount,
    ...sumBucketScalars(a, b),
    ...sumBucketSeries(a, b),
  }
}
