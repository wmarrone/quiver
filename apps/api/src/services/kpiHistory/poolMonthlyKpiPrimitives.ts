import {
  ADJUSTMENT_BUCKET_KEYS,
  HISTORY_ADJUSTMENT_BUCKET_SCALAR_KEYS,
  PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS,
  historyRevenueBucketKey,
  revenueBucketSeriesKey,
} from '@quiver/types'
import type { MonthlyKpiPrimitives } from '../../entities/RptOrgLocationMonthlyKpiSnapshot'
import type { PlannerPrimitives } from '../vcp/vcpPlannerPrimitiveTypes'

const SCALAR_KEYS = [
  'revenueCents',
  'totalUnits',
  'tpaUnits',
  'atpWeightedCents',
  'atpShareSum',
  'atpPrivateWeightedCents',
  'atpPrivateShareSum',
  'tpaFitCents',
  'tpaFitCount',
  'tpaAddlCents',
  'hours',
  'usedMinutes',
  'existingMinutes',
  'existingPatients',
  'newHelpedMinutes',
  'newHelpedPatients',
  'newNotHelpedMinutes',
  'newNotHelpedPatients',
  'tpaHelpedMinutes',
  'tpaHelpedPatients',
  'newPatientCount',
  'repurchaseOppCount',
  'newCohort',
  'repurchaseCohort',
  'activeDatabase',
  'declineFellOut',
  'declinePriorActive',
  'closeNewPatientCount',
  'closeClosedCount',
  'channelNewTpaCount',
  'channelNewPrivateCount',
  'channelBookedTpaSoldPrivateCount',
  'channelBookedPrivateSoldTpaCount',
  'channelBookedTpaClosedCount',
  'channelPrivate',
  'channelTpa',
  'repurchaseRateOppCount',
  'repurchasedCount',
  'tnsCount',
  'oppScheduledCount',
  'oppScheduledCompletedCount',
  'opportunityCount',
  'testApptScheduledCount',
  'testApptKeptCount',
  'testApptNoShowCount',
  'testApptCanceledCount',
  'opportunisticOppCount',
  'opportunisticOppClosedCount',
  'closeReversalNewCount',
  'closeReversalOpportunisticCount',
  'closeReversalRepurchaseCount',
  'closeReversalBookedTpaCount',
  'closeReversalBookedTpaBilledPrivateCount',
  'closeReversalBookedPrivateBilledTpaCount',
  'adjustmentNullLinkCount',
  'invoicedCents',
  'deliveredCents',
  'deliveredUnverifiedCents',
  'collectedCents',
  'adjustmentCents',
  'draftPaymentCents',
  'refundCents',
  ...HISTORY_ADJUSTMENT_BUCKET_SCALAR_KEYS,
] as const satisfies readonly (keyof MonthlyKpiPrimitives)[]

export function emptyMonthlyKpiPrimitives(): MonthlyKpiPrimitives {
  const row = {} as MonthlyKpiPrimitives
  for (const key of SCALAR_KEYS) row[key] = 0
  return row
}

function seriesHead(series: readonly number[] | undefined): number {
  return series?.[0] ?? 0
}

/** One stored month. Series stay out of the row; the first cell is the month. */
export function monthlyPrimitivesFromPlanner(
  source: PlannerPrimitives,
  financial: Pick<
    MonthlyKpiPrimitives,
    | 'invoicedCents'
    | 'deliveredCents'
    | 'deliveredUnverifiedCents'
    | 'collectedCents'
    | 'adjustmentCents'
    | 'draftPaymentCents'
    | 'refundCents'
  >,
): MonthlyKpiPrimitives {
  return {
    ...emptyMonthlyKpiPrimitives(),
    revenueCents: source.revenueCents,
    totalUnits: source.totalUnits,
    tpaUnits: source.tpaUnits,
    atpWeightedCents: source.atpWeightedCents,
    atpShareSum: source.atpShareSum,
    atpPrivateWeightedCents: source.atpPrivateWeightedCents,
    atpPrivateShareSum: source.atpPrivateShareSum,
    tpaFitCents: source.tpaFitCents,
    tpaFitCount: source.tpaFitCount,
    tpaAddlCents: source.tpaAddlCents,
    hours: seriesHead(source.hoursSeries),
    usedMinutes: source.usedMinutes,
    existingMinutes: source.existingMinutes,
    existingPatients: source.existingPatients,
    newHelpedMinutes: source.newHelpedMinutes,
    newHelpedPatients: source.newHelpedPatients,
    newNotHelpedMinutes: source.newNotHelpedMinutes,
    newNotHelpedPatients: source.newNotHelpedPatients,
    tpaHelpedMinutes: source.tpaHelpedMinutes,
    tpaHelpedPatients: source.tpaHelpedPatients,
    newPatientCount: source.newPatientCount,
    repurchaseOppCount: source.repurchaseOppCount,
    newCohort: seriesHead(source.newCohortSeries),
    repurchaseCohort: seriesHead(source.repurchaseCohortSeries),
    activeDatabase: seriesHead(source.activeSeries),
    declineFellOut: seriesHead(source.declineFellOutSeries),
    declinePriorActive: seriesHead(source.declinePriorActiveSeries),
    closeNewPatientCount: source.closeNewPatientCount,
    closeClosedCount: source.closeClosedCount,
    channelNewTpaCount: source.channelNewTpaCount,
    channelNewPrivateCount: source.channelNewPrivateCount,
    channelBookedTpaSoldPrivateCount: source.channelBookedTpaSoldPrivateCount,
    channelBookedPrivateSoldTpaCount: source.channelBookedPrivateSoldTpaCount,
    channelBookedTpaClosedCount: source.channelBookedTpaClosedCount,
    channelPrivate: seriesHead(source.channelPrivateSeries),
    channelTpa: seriesHead(source.channelTpaSeries),
    repurchaseRateOppCount: source.repurchaseRateOppCount,
    repurchasedCount: source.repurchasedCount,
    tnsCount: source.tnsCount,
    oppScheduledCount: source.oppScheduledCount,
    oppScheduledCompletedCount: source.oppScheduledCompletedCount,
    opportunityCount: source.opportunityCount,
    testApptScheduledCount: source.testApptScheduledCount,
    testApptKeptCount: source.testApptKeptCount,
    testApptNoShowCount: source.testApptNoShowCount,
    testApptCanceledCount: source.testApptCanceledCount,
    opportunisticOppCount: source.opportunisticOppCount,
    opportunisticOppClosedCount: source.opportunisticOppClosedCount,
    closeReversalNewCount: source.closeReversalNewCount,
    closeReversalOpportunisticCount: source.closeReversalOpportunisticCount,
    closeReversalRepurchaseCount: source.closeReversalRepurchaseCount,
    closeReversalBookedTpaCount: source.closeReversalBookedTpaCount,
    closeReversalBookedTpaBilledPrivateCount: source.closeReversalBookedTpaBilledPrivateCount,
    closeReversalBookedPrivateBilledTpaCount: source.closeReversalBookedPrivateBilledTpaCount,
    adjustmentNullLinkCount: source.adjustmentNullLinkCount,
    ...financial,
    ...historyBucketsFromPlanner(source),
  }
}

function historyBucketsFromPlanner(
  source: PlannerPrimitives,
): Record<(typeof HISTORY_ADJUSTMENT_BUCKET_SCALAR_KEYS)[number], number> {
  const out = {} as Record<(typeof HISTORY_ADJUSTMENT_BUCKET_SCALAR_KEYS)[number], number>
  for (const key of PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS) out[key] = source[key]
  for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
    out[historyRevenueBucketKey(bucket)] = source[revenueBucketSeriesKey(bucket)]?.[0] ?? 0
  }
  return out
}

export type PooledMonthlyKpis = {
  primitives: MonthlyKpiPrimitives
  /** False when practice-distinct and location rows were mixed in one pool. */
  activeDatabaseComplete: boolean
}

/** Field-wise sum. Practice-distinct counts sum only when every row carries one. */
export function poolMonthlyKpiPrimitives(rows: readonly MonthlyKpiPrimitives[]): PooledMonthlyKpis {
  const primitives = emptyMonthlyKpiPrimitives()
  for (const row of rows) {
    for (const key of SCALAR_KEYS) primitives[key] += row[key] ?? 0
  }
  const distinctRows = rows.filter((row) => row.activeDatabasePracticeDistinct != null)
  const complete =
    rows.length === 0 || distinctRows.length === 0 || distinctRows.length === rows.length
  if (complete && distinctRows.length === rows.length && rows.length > 0) {
    primitives.activeDatabasePracticeDistinct = distinctRows.reduce(
      (sum, row) => sum + (row.activeDatabasePracticeDistinct ?? 0),
      0,
    )
  }
  return { primitives, activeDatabaseComplete: complete }
}

/** Rebuild the one-month planner input the assembler already knows. */
export function plannerPrimitivesFromMonthly(
  row: MonthlyKpiPrimitives,
  monthKey: string,
): PlannerPrimitives {
  const one = (value: number) => [value]
  return {
    monthKeys: [monthKey],
    revenueCents: row.revenueCents,
    revenueCentsSeries: one(row.revenueCents),
    totalUnits: row.totalUnits,
    tpaUnits: row.tpaUnits,
    atpWeightedCents: row.atpWeightedCents,
    atpShareSum: row.atpShareSum,
    atpPrivateWeightedCents: row.atpPrivateWeightedCents,
    atpPrivateShareSum: row.atpPrivateShareSum,
    tpaFitCents: row.tpaFitCents,
    tpaFitCount: row.tpaFitCount,
    tpaAddlCents: row.tpaAddlCents,
    hoursSeries: one(row.hours),
    usedMinutes: row.usedMinutes,
    usedMinutesSeries: one(row.usedMinutes),
    existingMinutes: row.existingMinutes,
    existingPatients: row.existingPatients,
    newHelpedMinutes: row.newHelpedMinutes,
    newHelpedPatients: row.newHelpedPatients,
    newNotHelpedMinutes: row.newNotHelpedMinutes,
    newNotHelpedPatients: row.newNotHelpedPatients,
    tpaHelpedMinutes: row.tpaHelpedMinutes,
    tpaHelpedPatients: row.tpaHelpedPatients,
    newPatientCount: row.newPatientCount,
    repurchaseOppCount: row.repurchaseOppCount,
    newCohortSeries: one(row.newCohort),
    repurchaseCohortSeries: one(row.repurchaseCohort),
    activeSeries: one(row.activeDatabase),
    declineFellOutSeries: one(row.declineFellOut),
    declinePriorActiveSeries: one(row.declinePriorActive),
    closeNewPatientCount: row.closeNewPatientCount,
    closeClosedCount: row.closeClosedCount,
    channelNewTpaCount: row.channelNewTpaCount,
    channelNewPrivateCount: row.channelNewPrivateCount,
    channelBookedTpaSoldPrivateCount: row.channelBookedTpaSoldPrivateCount,
    channelBookedPrivateSoldTpaCount: row.channelBookedPrivateSoldTpaCount,
    channelBookedTpaClosedCount: row.channelBookedTpaClosedCount,
    channelPrivateSeries: one(row.channelPrivate),
    channelTpaSeries: one(row.channelTpa),
    repurchaseRateOppCount: row.repurchaseRateOppCount,
    repurchasedCount: row.repurchasedCount,
    tnsCount: row.tnsCount,
    oppScheduledCount: row.oppScheduledCount,
    oppScheduledCompletedCount: row.oppScheduledCompletedCount,
    opportunityCount: row.opportunityCount,
    oppScheduledSeries: one(row.oppScheduledCount),
    opportunitySeries: one(row.opportunityCount),
    testApptScheduledCount: row.testApptScheduledCount,
    testApptKeptCount: row.testApptKeptCount,
    testApptNoShowCount: row.testApptNoShowCount,
    testApptCanceledCount: row.testApptCanceledCount,
    opportunisticOppCount: row.opportunisticOppCount,
    opportunisticOppClosedCount: row.opportunisticOppClosedCount,
    closeReversalNewCount: row.closeReversalNewCount,
    closeReversalOpportunisticCount: row.closeReversalOpportunisticCount,
    closeReversalRepurchaseCount: row.closeReversalRepurchaseCount,
    closeReversalBookedTpaCount: row.closeReversalBookedTpaCount,
    closeReversalBookedTpaBilledPrivateCount: row.closeReversalBookedTpaBilledPrivateCount,
    closeReversalBookedPrivateBilledTpaCount: row.closeReversalBookedPrivateBilledTpaCount,
    adjustmentNullLinkCount: row.adjustmentNullLinkCount,
    ...plannerBucketsFromMonthly(row),
  }
}

function plannerBucketsFromMonthly(
  row: MonthlyKpiPrimitives,
): Pick<
  PlannerPrimitives,
  | (typeof PLANNER_ADJUSTMENT_BUCKET_SCALAR_KEYS)[number]
  | 'revenuePriceConcessionCentsSeries'
  | 'revenueWriteOffCentsSeries'
  | 'revenueNegotiatedRateCentsSeries'
  | 'revenueOtherCentsSeries'
> {
  const one = (value: number) => [value]
  return {
    revenuePriceConcessionCentsSeries: one(row.revenuePriceConcessionCents),
    revenueWriteOffCentsSeries: one(row.revenueWriteOffCents),
    revenueNegotiatedRateCentsSeries: one(row.revenueNegotiatedRateCents),
    revenueOtherCentsSeries: one(row.revenueOtherCents),
    atpPriceConcessionCents: row.atpPriceConcessionCents,
    atpWriteOffCents: row.atpWriteOffCents,
    atpNegotiatedRateCents: row.atpNegotiatedRateCents,
    atpOtherCents: row.atpOtherCents,
    atpPrivatePriceConcessionCents: row.atpPrivatePriceConcessionCents,
    atpPrivateWriteOffCents: row.atpPrivateWriteOffCents,
    atpPrivateNegotiatedRateCents: row.atpPrivateNegotiatedRateCents,
    atpPrivateOtherCents: row.atpPrivateOtherCents,
    tpaFitPriceConcessionCents: row.tpaFitPriceConcessionCents,
    tpaFitWriteOffCents: row.tpaFitWriteOffCents,
    tpaFitNegotiatedRateCents: row.tpaFitNegotiatedRateCents,
    tpaFitOtherCents: row.tpaFitOtherCents,
    tpaAddlPriceConcessionCents: row.tpaAddlPriceConcessionCents,
    tpaAddlWriteOffCents: row.tpaAddlWriteOffCents,
    tpaAddlNegotiatedRateCents: row.tpaAddlNegotiatedRateCents,
    tpaAddlOtherCents: row.tpaAddlOtherCents,
  }
}
