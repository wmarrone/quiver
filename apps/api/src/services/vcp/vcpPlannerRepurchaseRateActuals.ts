import type { DataSource } from 'typeorm'
import { haidSaleWithinWindowJoinSql, type SqlFragment } from '@quiver/definitions'
import { checkOrgCohortWatermarks } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import {
  queryCloseReversalsByLocation,
  type CloseReversalLocationCounts,
} from '../metrics/closeReversal'
import { applyCloseReversals, sumLocationReversals } from './vcpPlannerCloseReversalApply'

export type VcpPlannerRepurchaseRateParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerRepurchaseRateActuals = {
  repurchaseRateActual: number | null
}

export type VcpPlannerRepurchaseRateCounts = {
  /** Repurchase-cohort opportunities in the window (denominator). */
  repurchaseOppCount: number
  /** Repurchase opps with a qualifying HAID close within 90 days (numerator). */
  repurchasedCount: number
}

export type VcpPlannerRepurchaseRateLocationCounts = VcpPlannerRepurchaseRateCounts & {
  locationId: number
}

type RepurchaseRateRow = {
  repurchaseOppCount: string | number | null
  repurchasedCount: string | number | null
}

type RepurchaseRateLocationRow = RepurchaseRateRow & {
  locationId: number | string
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function parseRepurchaseRatePercent(
  repurchasedCount: string | number | null | undefined,
  repurchaseOppCount: string | number | null | undefined,
): number | null {
  const denominator = Number(repurchaseOppCount)
  if (!Number.isFinite(denominator) || denominator === 0) {
    return null
  }
  const numerator = Number(repurchasedCount)
  if (!Number.isFinite(numerator)) {
    return null
  }
  return Math.round((numerator / denominator) * 10000) / 100
}

function repurchaseSaleJoin(window: TrailingMonthWindow): SqlFragment {
  return haidSaleWithinWindowJoinSql({
    testAlias: 'wro',
    testDateColumn: 'test_date',
    salesThroughDateExclusive: window.salesThroughDateExclusive,
  })
}

function repurchaseOppsCte(
  monthsLength: number,
  window: TrailingMonthWindow,
  locationIds?: number[],
): string {
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  return `
    WITH window_repurchase_opps AS (
      SELECT org_id, patient_id, test_date, location_id
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND cohort_type = 'repurchase'
        AND test_date IS NOT NULL
        AND (${buildMonthFilterClause(monthsLength)})
        ${locationClause}
    ),
    repurchased_opps AS (
      SELECT DISTINCT wro.org_id, wro.patient_id, wro.test_date
      FROM window_repurchase_opps wro
      ${repurchaseSaleJoin(window).sql}
    )
  `
}

function repurchaseBinds(
  orgIds: number[],
  window: TrailingMonthWindow,
  months: ReturnType<typeof eachMonthInWindow>,
  locationIds: number[] | undefined,
): unknown[] {
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const binds: unknown[] = [orgIds, ...monthParams]
  if (locationIds != null) binds.push(locationIds)
  binds.push(...repurchaseSaleJoin(window).binds)
  return binds
}

/**
 * Raw repurchase-rate numerator/denominator for the window.
 * Attribute each opp to the cohort member's location_id.
 */
export async function queryRepurchaseRateCounts(
  dataSource: DataSource,
  params: VcpPlannerRepurchaseRateParams,
): Promise<VcpPlannerRepurchaseRateCounts> {
  if (params.orgIds.length === 0) {
    return { repurchaseOppCount: 0, repurchasedCount: 0 }
  }

  await checkOrgCohortWatermarks(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<RepurchaseRateRow[]>(
    `
    ${repurchaseOppsCte(months.length, params.window, params.locationIds)}
    SELECT
      COUNT(*) AS repurchaseOppCount,
      COUNT(ro.patient_id) AS repurchasedCount
    FROM window_repurchase_opps wro
    LEFT JOIN repurchased_opps ro
      ON ro.org_id = wro.org_id
      AND ro.patient_id = wro.patient_id
      AND ro.test_date = wro.test_date
    `,
    repurchaseBinds(params.orgIds, params.window, months, params.locationIds),
  )

  const row = rows[0]
  return {
    repurchaseOppCount: Math.round(Number(row?.repurchaseOppCount ?? 0)) || 0,
    repurchasedCount: Math.round(Number(row?.repurchasedCount ?? 0)) || 0,
  }
}

/** Per-location repurchase-rate counts for snapshot gather. */
export async function queryRepurchaseRateCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerRepurchaseRateLocationCounts[]> {
  if (params.orgIds.length === 0) return []

  await checkOrgCohortWatermarks(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<RepurchaseRateLocationRow[]>(
    `
    ${repurchaseOppsCte(months.length, params.window)}
    SELECT
      wro.location_id AS locationId,
      COUNT(*) AS repurchaseOppCount,
      COUNT(ro.patient_id) AS repurchasedCount
    FROM window_repurchase_opps wro
    LEFT JOIN repurchased_opps ro
      ON ro.org_id = wro.org_id
      AND ro.patient_id = wro.patient_id
      AND ro.test_date = wro.test_date
    GROUP BY wro.location_id
    `,
    repurchaseBinds(params.orgIds, params.window, months, undefined),
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    repurchaseOppCount: Math.round(Number(row.repurchaseOppCount ?? 0)) || 0,
    repurchasedCount: Math.round(Number(row.repurchasedCount ?? 0)) || 0,
  }))
}

export async function queryVcpPlannerRepurchaseRateActuals(
  dataSource: DataSource,
  params: VcpPlannerRepurchaseRateParams,
  reversalRows?: readonly CloseReversalLocationCounts[],
): Promise<VcpPlannerRepurchaseRateActuals> {
  const [counts, reversals] = await Promise.all([
    queryRepurchaseRateCounts(dataSource, params),
    reversalRows ?? queryCloseReversalsByLocation(dataSource, params),
  ])
  const adjusted = applyCloseReversals(
    {
      closeClosedCount: 0,
      tnsCount: 0,
      opportunisticOppClosedCount: 0,
      repurchasedCount: counts.repurchasedCount,
      channelBookedTpaClosedCount: 0,
      channelBookedTpaSoldPrivateCount: 0,
      channelBookedPrivateSoldTpaCount: 0,
    },
    sumLocationReversals(reversals),
  )
  return {
    repurchaseRateActual: parseRepurchaseRatePercent(
      adjusted.repurchasedCount,
      counts.repurchaseOppCount,
    ),
  }
}
