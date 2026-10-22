import { In, type DataSource } from 'typeorm'
import type { VcpActualsHorizon, VcpPlannerActualsResponse } from '@quiver/types'
import { RptLocationMonthlyHours } from '../../entities/RptLocationMonthlyHours'
import { calendarMonthFromUtcMonthIndex, sumHours } from '../rpt/rptProviderHoursService'
import {
  averageDeclineRatePercent,
  computeDeclineRatePercent,
} from './vcpPlannerActiveDatabaseDeclineActuals'
import { queryDeclineLocationMonthSeries } from './vcpPlannerActiveDatabaseDeclineActuals'
import { queryActiveDatabaseLocationMonthSeries } from './vcpPlannerActiveDatabaseActuals'
import { computeAverageTransactionPriceActual } from './vcpPlannerAverageTransactionPriceActuals'
import { queryAverageTransactionPriceByLocation } from './vcpPlannerAverageTransactionPriceActuals'
import { queryCloseRateCountsByLocation } from './vcpPlannerCloseRateActuals'
import { queryChannelPrimitivesByLocation } from './vcpPlannerNewPatientChannelActuals'
import { ensureOrgCohortMonths } from './vcpPlannerPatientCohortFacts'
import {
  queryOpportunityCountsByLocationMonth,
  queryScheduledOpportunityCountsByLocation,
} from './vcpPatientOpportunityQueries'
import { queryRevenueByLocationMonthly } from '../metrics/revenueByLocationMonth'
import { revenueActualFromCents } from './vcpPlannerRevenueActuals'
import { queryRepurchaseRateCountsByLocation } from './vcpPlannerRepurchaseRateActuals'
import { computeRevenuePerHourActual } from './vcpPlannerRevenuePerHourActuals'
import { queryOpportunisticTestingCountsByLocation } from './vcpPlannerOpportunisticTestingActuals'
import { queryTestAppointmentOutcomeCountsByLocation } from './vcpPlannerTestAppointmentOutcomeActuals'
import { queryTnsCountsByLocation } from './vcpPlannerTnsActuals'
import {
  computeTpaEconomicsActual,
  queryTpaEconomicsByLocation,
} from './vcpPlannerTpaEconomicsActuals'
import { computeTpaUnitPercentActual, queryUnitActualsByLocation } from './vcpPlannerUnitActuals'
import {
  computeUsedProviderHoursActual,
  computeUtilizationActual,
  queryUsedProviderMinutesByLocationMonthly,
} from './vcpPlannerUsedProviderHoursActuals'
import { computeVisitTimeAverage, queryVisitTimeByLocation } from './vcpPlannerVisitTimeActuals'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

/**
 * Additive per-metric primitives for one (orgIds, window[, location]) slice.
 *
 * Every field is either an additive numerator/denominator/count or a per-month
 * additive series aligned to `monthKeys`. All ratios / averages are derived at
 * assemble time from these primitives (never average-of-averages), so:
 *   - summing primitives across locations == the practice slice, and
 *   - summing primitives across rollup orgs == the multi-org practice slice.
 *
 * This is what the nightly snapshot persists; the read path re-hydrates it and
 * calls {@link assemblePlannerActuals}. Live path uses separate metric queries;
 * reconciliation tests pin snapshot == live equality.
 */
export type PlannerPrimitives = {
  /** Calendar `YYYY-M` (1-based month) keys aligned to every series array. */
  monthKeys: string[]

  // Revenue (invoice month).
  revenueCents: number
  revenueCentsSeries: number[]

  // HAID units (invoice window).
  totalUnits: number
  tpaUnits: number

  // Average transaction price (invoice window).
  atpTotalCents: number
  atpInvoiceCount: number
  atpPrivateTotalCents: number
  atpPrivateInvoiceCount: number

  // TPA economics (fee lines).
  tpaFitCents: number
  tpaFitCount: number
  tpaAddlCents: number

  // Hours available (unrounded per month; rounded only at assemble).
  hoursSeries: number[]

  // Used provider minutes (visit window total + per-month series).
  usedMinutes: number
  usedMinutesSeries: number[]

  // Visit-time numerators/denominators (window, last-seen-location attribution).
  existingMinutes: number
  existingPatients: number
  newHelpedMinutes: number
  newHelpedPatients: number
  newNotHelpedMinutes: number
  newNotHelpedPatients: number
  tpaHelpedMinutes: number
  tpaHelpedPatients: number

  // Patient cohorts (first-test month).
  newPatientCount: number
  repurchaseOppCount: number
  newCohortSeries: number[]
  repurchaseCohortSeries: number[]

  // Active database (per snapshot month; count is the last-month value).
  activeSeries: number[]
  declineFellOutSeries: number[]
  declinePriorActiveSeries: number[]

  // Patient-count / rate metrics attributed to first-test / cohort location.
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

  // Appointment-grain testing outcomes (no cohort filter).
  testApptScheduledCount: number
  testApptKeptCount: number
  testApptNoShowCount: number
  testApptCanceledCount: number

  // Opportunistic completed opportunities (AUDG on non-testing visit types).
  opportunisticOppCount: number
  opportunisticOppClosedCount: number
}

export function monthKeysForWindow(window: TrailingMonthWindow): string[] {
  return eachMonthInWindow(window).map(({ year, month }) => `${year}-${month + 1}`)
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
    atpTotalCents: 0,
    atpInvoiceCount: 0,
    atpPrivateTotalCents: 0,
    atpPrivateInvoiceCount: 0,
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
  }
}

/** True when any additive scalar or per-month series cell is non-zero. */
export function primitivesHaveActivity(p: PlannerPrimitives): boolean {
  if (p.revenueCents !== 0) return true
  if (p.totalUnits !== 0) return true
  if (p.tpaUnits !== 0) return true
  if (p.atpInvoiceCount !== 0) return true
  if (p.atpPrivateInvoiceCount !== 0) return true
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
    atpTotalCents: a.atpTotalCents + b.atpTotalCents,
    atpInvoiceCount: a.atpInvoiceCount + b.atpInvoiceCount,
    atpPrivateTotalCents: a.atpPrivateTotalCents + b.atpPrivateTotalCents,
    atpPrivateInvoiceCount: a.atpPrivateInvoiceCount + b.atpPrivateInvoiceCount,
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
  }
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
 * 0, so run this *after* the precompute hours fill. Cohorts go through the same
 * {@link ensureOrgCohortMonths} gate as the request path (it fills only when
 * `VCP_PLANNER_LAZY_MATERIALIZE` is on); the ensure has to stay awaited here
 * because the queries below read `rpt_org_monthly_cohort_member` directly and
 * would otherwise race the fill.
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

  await ensureOrgCohortMonths(dataSource, orgIds, window)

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
    closeRows,
    channelRows,
    oppMonthRows,
    scheduledRows,
    repurchaseRows,
    tnsRows,
    testApptRows,
    opportunisticRows,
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
    queryCloseRateCountsByLocation(dataSource, { orgIds, window }),
    queryChannelPrimitivesByLocation(dataSource, { orgIds, window }),
    queryOpportunityCountsByLocationMonth(dataSource, orgIds, window),
    queryScheduledOpportunityCountsByLocation(dataSource, orgIds, window),
    queryRepurchaseRateCountsByLocation(dataSource, { orgIds, window }),
    queryTnsCountsByLocation(dataSource, { orgIds, window }),
    queryTestAppointmentOutcomeCountsByLocation(dataSource, { orgIds, window }),
    queryOpportunisticTestingCountsByLocation(dataSource, { orgIds, window }),
  ])

  for (const row of revenueRows) {
    const i = monthIndex(row.year, row.month)
    if (i == null) continue
    const cell = loc(row.locationId)
    cell.revenueCentsSeries[i]! += row.revenueCents
    cell.revenueCents += row.revenueCents
  }

  for (const row of unitRows) {
    const cell = loc(row.locationId)
    cell.totalUnits += row.totalUnits
    cell.tpaUnits += row.tpaUnits
  }

  for (const row of atpRows) {
    const cell = loc(row.locationId)
    cell.atpTotalCents += row.totalCents
    cell.atpInvoiceCount += row.invoiceCount
    cell.atpPrivateTotalCents += row.privateTotalCents
    cell.atpPrivateInvoiceCount += row.privateInvoiceCount
  }

  for (const row of tpaRows) {
    const cell = loc(row.locationId)
    cell.tpaFitCents += row.fitCents
    cell.tpaFitCount += row.fitCount
    cell.tpaAddlCents += row.addlCents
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

  for (const row of closeRows) {
    const cell = loc(row.locationId)
    cell.closeNewPatientCount += row.newPatientCount
    cell.closeClosedCount += row.closedCount
  }

  for (const row of channelRows) {
    const cell = loc(row.locationId)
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

  let practice = emptyPrimitives(monthKeys)
  for (const cell of byLocation.values()) {
    practice = mergePrimitives(practice, cell)
  }

  return { practice, byLocation }
}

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
  const utcMonths = eachMonthInWindow(meta.window)
  const period = (i: number) => utcMonthPeriodDates(utcMonths[i]!.year, utcMonths[i]!.month)

  const revenueMonthlySeries = utcMonths.map((_, i) => {
    const { periodStart, periodEnd } = period(i)
    const cents = p.revenueCentsSeries[i] ?? 0
    return { periodStart, periodEnd, revenueCents: cents, revenue: revenueActualFromCents(cents) }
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
    totalUnitCountActual,
    tpaUnitCountActual,
    tpaUnitPercentActual: computeTpaUnitPercentActual(totalUnitCountActual, tpaUnitCountActual),
    averageTransactionPriceActual: computeAverageTransactionPriceActual(
      p.atpTotalCents,
      p.atpInvoiceCount,
    ),
    privateAverageTransactionPriceActual: computeAverageTransactionPriceActual(
      p.atpPrivateTotalCents,
      p.atpPrivateInvoiceCount,
    ),
    tpaFitFeeActual: tpaEconomics.tpaFitFeeActual,
    tpaAddlRevenueActual: tpaEconomics.tpaAddlRevenueActual,
    activeDatabaseCountActual: activeDatabaseMonthlySeries.at(-1)?.count ?? 0,
    activeDatabaseMonthlySeries,
    activeDatabaseDeclineRateActual: averageDeclineRatePercent(activeDatabaseDeclineMonthlySeries),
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
    opportunisticOppCountActual: p.opportunisticOppCount,
    opportunisticOppClosedCountActual: p.opportunisticOppClosedCount,
    opportunisticOppSharePercentActual: percent2(p.opportunisticOppCount, p.opportunityCount),
    closeRateActual: percent2(p.closeClosedCount, p.closeNewPatientCount),
    newPatientTpaCountActual: p.channelNewTpaCount,
    newPatientPrivateCountActual: p.channelNewPrivateCount,
    bookedTpaSoldPrivateCountActual: p.channelBookedTpaSoldPrivateCount,
    bookedPrivateSoldTpaCountActual: p.channelBookedPrivateSoldTpaCount,
    tpaCloseRateActual: percent2(p.channelBookedTpaClosedCount, p.channelNewTpaCount),
    newPatientChannelMonthlySeries,
    repurchaseRateActual: percent2(p.repurchasedCount, p.repurchaseRateOppCount),
    patientTestedNotSoldCountActual: p.tnsCount,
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
