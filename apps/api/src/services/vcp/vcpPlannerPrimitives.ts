import { In, type DataSource } from 'typeorm'
import { RptLocationMonthlyHours } from '../../entities/RptLocationMonthlyHours'
import { calendarMonthFromUtcMonthIndex } from '../rpt/rptProviderHoursService'
import { queryDeclineLocationMonthSeries } from './vcpPlannerActiveDatabaseDeclineActuals'
import { queryActiveDatabaseLocationMonthSeries } from './vcpPlannerActiveDatabaseActuals'
import { queryAverageTransactionPriceByLocation } from './vcpPlannerAverageTransactionPriceActuals'
import { queryCloseReversalsByLocation } from '../metrics/closeReversal'
import { queryChannelPrimitivesByLocation } from './vcpPlannerNewPatientChannelActuals'
import { checkOrgCohortWatermarks } from './vcpPlannerPatientCohortFacts'
import {
  queryOpportunityCountsByLocationMonth,
  queryScheduledOpportunityCountsByLocation,
} from './vcpPatientOpportunityQueries'
import {
  ADJUSTMENT_BUCKET_KEYS,
  plannerBucketScalarKey,
  revenueBucketSeriesKey,
} from '@quiver/types'
import { queryRevenueByLocationMonthly } from '../metrics/revenueByLocationMonth'
import { queryRepurchaseRateCountsByLocation } from './vcpPlannerRepurchaseRateActuals'
import { queryOpportunisticTestingCountsByLocation } from './vcpPlannerOpportunisticTestingActuals'
import { queryTestAppointmentOutcomeCountsByLocation } from './vcpPlannerTestAppointmentOutcomeActuals'
import { queryTnsCountsByLocation } from './vcpPlannerTnsActuals'
import { queryTpaEconomicsByLocation } from './vcpPlannerTpaEconomicsActuals'
import { queryUnitActualsByLocation } from './vcpPlannerUnitActuals'
import { queryUsedProviderMinutesByLocationMonthly } from './vcpPlannerUsedProviderHoursActuals'
import { queryVisitTimeByLocation } from './vcpPlannerVisitTimeActuals'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'

import {
  emptyPrimitives,
  mergePrimitives,
  type PlannerPrimitives,
} from './vcpPlannerPrimitiveTypes'

export {
  emptyPrimitives,
  mergePrimitives,
  primitivesHaveActivity,
  type PlannerPrimitives,
} from './vcpPlannerPrimitiveTypes'

export function monthKeysForWindow(window: TrailingMonthWindow): string[] {
  return eachMonthInWindow(window).map(({ year, month }) => `${year}-${month + 1}`)
}

export type GatherPlannerPrimitivesResult = {
  /** Full practice slice for the org set (merge of all location slices). */
  practice: PlannerPrimitives
  /** Per-location slice (0 = unattributed sentinel). */
  byLocation: Map<number, PlannerPrimitives>
}

type CohortLocationRow = {
  year: number | string
  month: number | string
  locationId: number | string
  cohortType: string
  count: number | string
}

/**
 * Compute every planner primitive for one org set over a window, both rolled up
 * to practice and broken out per location.
 *
 * Hours are read-only here: missing `rpt_location_monthly_hours` cells contribute
 * 0, so run this *after* the precompute hours fill. Cohorts are read-only too:
 * {@link checkOrgCohortWatermarks} only reports missing months. Precompute writes
 * cohort rows before this gather, so a completed run finds nothing missing.
 */
export async function gatherPlannerPrimitives(
  dataSource: DataSource,
  params: { orgIds: readonly number[]; window: TrailingMonthWindow },
): Promise<GatherPlannerPrimitivesResult> {
  const orgIds = [...params.orgIds]
  const window = params.window
  const monthKeys = monthKeysForWindow(window)
  const idxByKey = new Map(monthKeys.map((key, i) => [key, i]))

  const byLocation = new Map<number, PlannerPrimitives>()
  const loc = (locationId: number): PlannerPrimitives => {
    let cell = byLocation.get(locationId)
    if (cell == null) {
      cell = emptyPrimitives(monthKeys)
      byLocation.set(locationId, cell)
    }
    return cell
  }
  const monthIndex = (year: number, calendarMonth1: number): number | undefined =>
    idxByKey.get(`${year}-${calendarMonth1}`)

  if (orgIds.length === 0) {
    return { practice: emptyPrimitives(monthKeys), byLocation }
  }

  await checkOrgCohortWatermarks(dataSource, orgIds, window)

  const calendarMonths = eachMonthInWindow(window).map(({ year, month }) =>
    calendarMonthFromUtcMonthIndex(year, month),
  )
  const years = [...new Set(calendarMonths.map((m) => m.year))]
  const monthNumbers = [...new Set(calendarMonths.map((m) => m.month))]

  const [
    revenueRows,
    unitRows,
    atpRows,
    tpaRows,
    usedRows,
    visitRows,
    hoursRows,
    activeRows,
    declineRows,
    cohortRows,
    channelRows,
    oppMonthRows,
    scheduledRows,
    repurchaseRows,
    tnsRows,
    testApptRows,
    opportunisticRows,
    reversalRows,
  ] = await Promise.all([
    queryRevenueByLocationMonthly(dataSource, { orgIds, window }),
    queryUnitActualsByLocation(dataSource, { orgIds, window }),
    queryAverageTransactionPriceByLocation(dataSource, { orgIds, window }),
    queryTpaEconomicsByLocation(dataSource, { orgIds, window }),
    queryUsedProviderMinutesByLocationMonthly(dataSource, { orgIds, window }),
    queryVisitTimeByLocation(dataSource, { orgIds, window }),
    dataSource.getRepository(RptLocationMonthlyHours).find({
      where: { orgId: In(orgIds), year: In(years), month: In(monthNumbers) },
    }),
    queryActiveDatabaseLocationMonthSeries(dataSource, { orgIds, window }),
    queryDeclineLocationMonthSeries(dataSource, { orgIds, window }),
    dataSource.query<CohortLocationRow[]>(
      `
      SELECT year, month, location_id AS locationId, cohort_type AS cohortType,
        COUNT(DISTINCT patient_id) AS count
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND (${calendarMonths.map(() => '(year = ? AND month = ?)').join(' OR ')})
      GROUP BY year, month, location_id, cohort_type
      `,
      [orgIds, ...calendarMonths.flatMap((m) => [m.year, m.month])],
    ),
    queryChannelPrimitivesByLocation(dataSource, { orgIds, window }),
    queryOpportunityCountsByLocationMonth(dataSource, orgIds, window),
    queryScheduledOpportunityCountsByLocation(dataSource, orgIds, window),
    queryRepurchaseRateCountsByLocation(dataSource, { orgIds, window }),
    queryTnsCountsByLocation(dataSource, { orgIds, window }),
    queryTestAppointmentOutcomeCountsByLocation(dataSource, { orgIds, window }),
    queryOpportunisticTestingCountsByLocation(dataSource, { orgIds, window }),
    queryCloseReversalsByLocation(dataSource, { orgIds, window }),
  ])

  for (const row of revenueRows.rows) {
    const i = monthIndex(row.year, row.month)
    if (i == null) continue
    const cell = loc(row.locationId)
    cell.revenueCentsSeries[i]! += row.revenueCents
    cell.revenueCents += row.revenueCents
    for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
      cell[revenueBucketSeriesKey(bucket)][i]! += row.buckets[bucket]
    }
  }

  for (const row of unitRows) {
    const cell = loc(row.locationId)
    cell.totalUnits += row.totalUnits
    cell.tpaUnits += row.tpaUnits
  }

  for (const row of atpRows) {
    const cell = loc(row.locationId)
    cell.atpWeightedCents += row.weightedCents
    cell.atpShareSum += row.shareSum
    cell.atpPrivateWeightedCents += row.privateWeightedCents
    cell.atpPrivateShareSum += row.privateShareSum
    for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
      cell[plannerBucketScalarKey('atp', bucket)] += row.buckets[bucket]
      cell[plannerBucketScalarKey('atpPrivate', bucket)] += row.privateBuckets[bucket]
    }
  }

  for (const row of tpaRows) {
    const cell = loc(row.locationId)
    cell.tpaFitCents += row.fitCents
    cell.tpaFitCount += row.fitCount
    cell.tpaAddlCents += row.addlCents
    for (const bucket of ADJUSTMENT_BUCKET_KEYS) {
      cell[plannerBucketScalarKey('tpaFit', bucket)] += row.fitBuckets[bucket]
      cell[plannerBucketScalarKey('tpaAddl', bucket)] += row.addlBuckets[bucket]
    }
  }

  for (const row of usedRows) {
    const i = monthIndex(row.year, row.month)
    if (i == null) continue
    const cell = loc(row.locationId)
    cell.usedMinutes += row.totalMinutes
    cell.usedMinutesSeries[i]! += row.totalMinutes
  }

  for (const row of visitRows) {
    const cell = loc(row.locationId)
    cell.existingMinutes += row.existingMinutes
    cell.existingPatients += row.existingPatients
    cell.newHelpedMinutes += row.newHelpedMinutes
    cell.newHelpedPatients += row.newHelpedPatients
    cell.newNotHelpedMinutes += row.newNotHelpedMinutes
    cell.newNotHelpedPatients += row.newNotHelpedPatients
    cell.tpaHelpedMinutes += row.tpaHelpedMinutes
    cell.tpaHelpedPatients += row.tpaHelpedPatients
  }

  for (const row of hoursRows) {
    const i = monthIndex(row.year, row.month)
    if (i == null) continue
    loc(row.locationId).hoursSeries[i]! += parseFloat(row.hours) || 0
  }

  for (const row of activeRows) {
    const i = monthIndex(row.year, row.month + 1)
    if (i == null) continue
    loc(row.locationId).activeSeries[i]! += row.count
  }

  for (const row of declineRows) {
    const i = monthIndex(row.year, row.month + 1)
    if (i == null) continue
    const cell = loc(row.locationId)
    cell.declineFellOutSeries[i]! += row.fellOutCount
    cell.declinePriorActiveSeries[i]! += row.priorActiveCount
  }

  for (const row of cohortRows) {
    const year = Number(row.year)
    const month = Number(row.month)
    const i = monthIndex(year, month)
    if (i == null) continue
    const cell = loc(Number(row.locationId) || 0)
    const count = Math.round(Number(row.count)) || 0
    if (row.cohortType === 'new_patient') {
      cell.newCohortSeries[i]! += count
      cell.newPatientCount += count
    } else if (row.cohortType === 'repurchase') {
      cell.repurchaseCohortSeries[i]! += count
      cell.repurchaseOppCount += count
    }
  }

  for (const row of channelRows) {
    const cell = loc(row.locationId)
    cell.closeNewPatientCount += row.newPatientTpaCount + row.newPatientPrivateCount
    cell.closeClosedCount += row.closedCount
    cell.channelNewTpaCount += row.newPatientTpaCount
    cell.channelNewPrivateCount += row.newPatientPrivateCount
    cell.channelBookedTpaSoldPrivateCount += row.bookedTpaSoldPrivateCount
    cell.channelBookedPrivateSoldTpaCount += row.bookedPrivateSoldTpaCount
    cell.channelBookedTpaClosedCount += row.bookedTpaClosedCount
    for (const point of row.monthly) {
      const i = monthIndex(point.year, point.month)
      if (i == null) continue
      cell.channelPrivateSeries[i]! += point.privateCount
      cell.channelTpaSeries[i]! += point.tpaCount
    }
  }

  for (const row of oppMonthRows) {
    const i = monthIndex(row.year, row.month)
    if (i == null) continue
    const cell = loc(row.locationId)
    cell.opportunitySeries[i]! += row.count
    cell.opportunityCount += row.count
  }

  for (const row of scheduledRows) {
    const cell = loc(row.locationId)
    cell.oppScheduledCount += row.scheduledCount
    cell.oppScheduledCompletedCount += row.scheduledCompletedCount
    for (let i = 0; i < monthKeys.length; i++) {
      cell.oppScheduledSeries[i]! += row.scheduledSeries[i] ?? 0
    }
  }

  for (const row of repurchaseRows) {
    const cell = loc(row.locationId)
    cell.repurchaseRateOppCount += row.repurchaseOppCount
    cell.repurchasedCount += row.repurchasedCount
  }

  for (const row of tnsRows) {
    loc(row.locationId).tnsCount += row.tnsCount
  }

  for (const row of testApptRows) {
    const cell = loc(row.locationId)
    cell.testApptScheduledCount += row.scheduledCount
    cell.testApptKeptCount += row.keptCount
    cell.testApptNoShowCount += row.noShowCount
    cell.testApptCanceledCount += row.canceledCount
  }

  for (const row of opportunisticRows) {
    const cell = loc(row.locationId)
    cell.opportunisticOppCount += row.opportunisticCount
    cell.opportunisticOppClosedCount += row.opportunisticClosedCount
  }

  for (const row of reversalRows) {
    const cell = loc(row.locationId)
    cell.closeReversalNewCount += row.closeReversalNewCount
    cell.closeReversalOpportunisticCount += row.closeReversalOpportunisticCount
    cell.closeReversalRepurchaseCount += row.closeReversalRepurchaseCount
    cell.closeReversalBookedTpaCount += row.closeReversalBookedTpaCount
    cell.closeReversalBookedTpaBilledPrivateCount += row.closeReversalBookedTpaBilledPrivateCount
    cell.closeReversalBookedPrivateBilledTpaCount += row.closeReversalBookedPrivateBilledTpaCount
  }
  let practice = emptyPrimitives(monthKeys)
  for (const cell of byLocation.values()) {
    practice = mergePrimitives(practice, cell)
  }
  practice.adjustmentNullLinkCount = revenueRows.nullLinkCount

  return { practice, byLocation }
}

export { assemblePlannerActuals, type AssemblePlannerMeta } from './vcpPlannerAssemble'
