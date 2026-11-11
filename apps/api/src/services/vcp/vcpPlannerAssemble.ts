import {
  emptyAdjustmentBuckets,
  plannerBucketScalarKey,
  revenueBucketSeriesKey,
  ADJUSTMENT_BUCKET_KEYS,
  type AdjustmentBuckets,
  type VcpActualsHorizon,
  type VcpPlannerActualsResponse,
} from '@quiver/types'
import { sumHours } from '../rpt/rptProviderHoursService'
import { computeDeclineRatePercent } from './vcpPlannerActiveDatabaseDeclineActuals'
import { computeAverageTransactionPriceActual } from './vcpPlannerAverageTransactionPriceActuals'
import { applyCloseReversals } from './vcpPlannerCloseReversalApply'
import type { PlannerPrimitives } from './vcpPlannerPrimitiveTypes'
import { revenueActualFromCents } from './vcpPlannerRevenueActuals'
import { computeRevenuePerHourActual } from './vcpPlannerRevenuePerHourActuals'
import { computeTpaEconomicsActual } from './vcpPlannerTpaEconomicsActuals'
import { derivePlannerWindowRates } from './vcpPlannerDerivedRates'
import { computeTpaUnitPercentActual } from './vcpPlannerUnitActuals'
import {
  computeUsedProviderHoursActual,
  computeUtilizationActual,
} from './vcpPlannerUsedProviderHoursActuals'
import { computeVisitTimeAverage } from './vcpPlannerVisitTimeActuals'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

export type AssemblePlannerMeta = {
  horizon: VcpActualsHorizon
  computedAt: string
  window: TrailingMonthWindow
  practiceOrgCount: number
  practiceOrgSlugs: readonly string[]
}

/** Two-decimal percent (matches close-rate / repurchase / booked-TPA rounding). */
function percent2(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(denominator) || denominator === 0) return null
  if (!Number.isFinite(numerator)) return null
  return Math.round((numerator / denominator) * 10000) / 100
}

/**
 * Build a full planner actuals response from additive primitives.
 * Used by the snapshot read path; the live path is verified equal by the
 * reconciliation test (live assembles via Promise.all of metric queries).
 */
export function assemblePlannerActuals(
  p: PlannerPrimitives,
  meta: AssemblePlannerMeta,
): VcpPlannerActualsResponse {
  const adjusted = applyCloseReversals(p, p)
  const utcMonths = eachMonthInWindow(meta.window)
  const period = (i: number) => utcMonthPeriodDates(utcMonths[i]!.year, utcMonths[i]!.month)

  const revenueMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    const cents = p.revenueCentsSeries[i] ?? 0
    const adjustmentBuckets = emptyAdjustmentBuckets()
    for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
      adjustmentBuckets[bucket] = p[revenueBucketSeriesKey(bucket)][i] ?? 0
    }
    return {
      periodStart,
      periodEnd,
      revenueCents: cents,
      revenue: revenueActualFromCents(cents),
      adjustmentBuckets,
    }
  })

  const activeDatabaseMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, count: p.activeSeries[i] ?? 0 }
  })

  const activeDatabaseDeclineMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    const fellOutCount = p.declineFellOutSeries[i] ?? 0
    const priorActiveCount = p.declinePriorActiveSeries[i] ?? 0
    return {
      periodStart,
      periodEnd,
      fellOutCount,
      priorActiveCount,
      declineRatePercent: computeDeclineRatePercent(fellOutCount, priorActiveCount),
    }
  })

  const hoursAvailableMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, hours: Math.round(p.hoursSeries[i] ?? 0) }
  })
  const hoursAvailableActual = sumHours(hoursAvailableMonthlySeries.map((point) => point.hours))

  const usedProviderHoursMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, hours: Math.round((p.usedMinutesSeries[i] ?? 0) / 60) }
  })

  const newPatientCohortMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, count: p.newCohortSeries[i] ?? 0 }
  })
  const repurchaseCohortMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, count: p.repurchaseCohortSeries[i] ?? 0 }
  })

  const totalUnitCountActual = Math.round(p.totalUnits)
  const tpaUnitCountActual = Math.round(p.tpaUnits)
  const revenueActual = revenueActualFromCents(p.revenueCents)
  const usedProviderHoursActual = computeUsedProviderHoursActual(
    p.usedMinutes,
  ).usedProviderHoursActual
  const tpaEconomics = computeTpaEconomicsActual(p.tpaFitCents, p.tpaFitCount, p.tpaAddlCents)

  const patientOppScheduledSeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, count: p.oppScheduledSeries[i] ?? 0 }
  })
  const patientOpportunitySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return { periodStart, periodEnd, count: p.opportunitySeries[i] ?? 0 }
  })
  const newPatientChannelMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    return {
      periodStart,
      periodEnd,
      privateCount: p.channelPrivateSeries[i] ?? 0,
      tpaCount: p.channelTpaSeries[i] ?? 0,
    }
  })

  const derived = derivePlannerWindowRates({
    opportunisticClosed: adjusted.opportunisticOppClosedCount,
    opportunisticOpps: p.opportunisticOppCount,
    testNoShow: p.testApptNoShowCount,
    testCanceled: p.testApptCanceledCount,
    testScheduled: p.testApptScheduledCount,
    declineSeries: activeDatabaseDeclineMonthlySeries,
  })

  return {
    horizon: meta.horizon,
    computedAt: meta.computedAt,
    periodStart: meta.window.periodStart,
    periodEnd: meta.window.periodEnd,
    practiceOrgCount: meta.practiceOrgCount,
    practiceOrgSlugs: meta.practiceOrgSlugs,
    revenueCents: p.revenueCents,
    revenueActual,
    revenueMonthlySeries,
    breakdowns: {
      atp: bucketsFor(p, 'atp'),
      privateAtp: bucketsFor(p, 'atpPrivate'),
      tpaFit: bucketsFor(p, 'tpaFit'),
      tpaAddl: bucketsFor(p, 'tpaAddl'),
    },
    totalUnitCountActual,
    tpaUnitCountActual,
    tpaUnitPercentActual: computeTpaUnitPercentActual(totalUnitCountActual, tpaUnitCountActual),
    averageTransactionPriceActual: computeAverageTransactionPriceActual(
      adjusted.atpWeightedCents,
      adjusted.atpShareSum,
    ),
    privateAverageTransactionPriceActual: computeAverageTransactionPriceActual(
      adjusted.atpPrivateWeightedCents,
      adjusted.atpPrivateShareSum,
    ),
    tpaFitFeeActual: tpaEconomics.tpaFitFeeActual,
    tpaAddlRevenueActual: tpaEconomics.tpaAddlRevenueActual,
    activeDatabaseCountActual: activeDatabaseMonthlySeries.at(-1)?.count ?? 0,
    activeDatabaseMonthlySeries,
    activeDatabaseDeclineRateActual: derived.activeDatabaseDeclineRateActual,
    activeDatabaseDeclineMonthlySeries,
    hoursAvailableActual,
    hoursAvailableMonthlySeries,
    usedProviderHoursActual,
    usedProviderHoursMonthlySeries,
    utilizationActual: computeUtilizationActual(usedProviderHoursActual, hoursAvailableActual),
    revenuePerHourActual: computeRevenuePerHourActual(revenueActual, hoursAvailableActual),
    patientOppScheduledCountActual: p.oppScheduledCount,
    patientOppScheduledMonthlySeries: patientOppScheduledSeries,
    patientOpportunityCountActual: p.opportunityCount,
    patientOpportunityMonthlySeries: patientOpportunitySeries,
    patientOppCompletedRateActual: percent2(p.oppScheduledCompletedCount, p.oppScheduledCount),
    patientOppScheduledCompletedCountActual: p.oppScheduledCompletedCount,
    testApptScheduledCountActual: p.testApptScheduledCount,
    testApptKeptCountActual: p.testApptKeptCount,
    testApptNoShowCountActual: p.testApptNoShowCount,
    testApptCanceledCountActual: p.testApptCanceledCount,
    testApptNoShowRateActual: derived.testApptNoShowRateActual,
    testApptCancelRateActual: derived.testApptCancelRateActual,
    opportunisticOppCountActual: p.opportunisticOppCount,
    opportunisticOppClosedCountActual: adjusted.opportunisticOppClosedCount,
    opportunisticCloseRateActual: derived.opportunisticCloseRateActual,
    opportunisticOppSharePercentActual: percent2(p.opportunisticOppCount, p.opportunityCount),
    closeRateActual: percent2(adjusted.closeClosedCount, p.closeNewPatientCount),
    newPatientTpaCountActual: p.channelNewTpaCount,
    newPatientPrivateCountActual: p.channelNewPrivateCount,
    bookedTpaSoldPrivateCountActual: adjusted.channelBookedTpaSoldPrivateCount,
    bookedPrivateSoldTpaCountActual: adjusted.channelBookedPrivateSoldTpaCount,
    tpaCloseRateActual: percent2(adjusted.channelBookedTpaClosedCount, p.channelNewTpaCount),
    newPatientChannelMonthlySeries,
    repurchaseRateActual: percent2(adjusted.repurchasedCount, p.repurchaseRateOppCount),
    repurchasedCountActual: adjusted.repurchasedCount,
    patientTestedNotSoldCountActual: adjusted.tnsCount,
    facts: {
      newPatientCount: p.newPatientCount,
      newPatientCohortMonthlySeries,
      repurchaseOppCount: p.repurchaseOppCount,
      repurchaseCohortMonthlySeries,
    },
    minutesSpentExistingActual: computeVisitTimeAverage(p.existingMinutes, p.existingPatients),
    existingPatientsSeenActual: p.existingPatients > 0 ? p.existingPatients : null,
    minutesSpentNewHelpedActual: computeVisitTimeAverage(p.newHelpedMinutes, p.newHelpedPatients),
    minutesSpentNewNotHelpedActual: computeVisitTimeAverage(
      p.newNotHelpedMinutes,
      p.newNotHelpedPatients,
    ),
    minutesSpentTpaHelpedActual: computeVisitTimeAverage(p.tpaHelpedMinutes, p.tpaHelpedPatients),
  }
}

function bucketsFor(
  primitives: PlannerPrimitives,
  figure: 'atp' | 'atpPrivate' | 'tpaFit' | 'tpaAddl',
): AdjustmentBuckets {
  const buckets = emptyAdjustmentBuckets()
  for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
    buckets[bucket] = primitives[plannerBucketScalarKey(figure, bucket)] ?? 0
  }
  return buckets
}
