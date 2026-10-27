import type { DataSource } from 'typeorm'
import { haidSaleWithinWindowJoinSql, type SqlFragment } from '@quiver/definitions'
import { attributedLocationSql } from './vcpAttributedLocation'
import { firstQualifyingTestRankSql } from '../metrics/firstQualifyingTest'
import { hearingTestEventsUnionParams, sqlHearingTestEventsUnion } from './vcpHearingTestEvents'
import type { TrailingMonthWindow } from './vcpTrailingWindow'
import {
  queryCloseReversalsByLocation,
  type CloseReversalLocationCounts,
} from '../metrics/closeReversal'
import { applyCloseReversals, sumLocationReversals } from './vcpPlannerCloseReversalApply'

export type VcpPlannerCloseRateParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerCloseRateActuals = {
  closeRateActual: number | null
}

export type VcpPlannerCloseRateCounts = {
  /** New patients whose first hearing test falls in the window (denominator). */
  newPatientCount: number
  /** New patients with a qualifying HAID close within 90 days (numerator). */
  closedCount: number
}

export type VcpPlannerCloseRateLocationCounts = VcpPlannerCloseRateCounts & {
  locationId: number
}

type CloseRateRow = {
  newPatientCount: string | number | null
  closedCount: string | number | null
}

type CloseRateLocationRow = CloseRateRow & {
  locationId: number | string
}

function parseCloseRatePercent(
  closedCount: string | number | null | undefined,
  newPatientCount: string | number | null | undefined,
): number | null {
  const denominator = Number(newPatientCount)
  if (!Number.isFinite(denominator) || denominator === 0) {
    return null
  }
  const numerator = Number(closedCount)
  if (!Number.isFinite(numerator)) {
    return null
  }
  return Math.round((numerator / denominator) * 10000) / 100
}

/** A new patient's close: the HAID sale join on `wnp.first_test_date`. */
export function newPatientSaleJoin(window: TrailingMonthWindow): SqlFragment {
  return haidSaleWithinWindowJoinSql({
    testAlias: 'wnp',
    testDateColumn: 'first_test_date',
    salesThroughDateExclusive: window.salesThroughDateExclusive,
  })
}

/** First hearing test per patient, with the location it was attributed to. */
function sqlCloseRateWindowCtes(window: TrailingMonthWindow, locationIds?: number[]): string {
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  return `
    WITH hearing_test_events AS (
      ${sqlHearingTestEventsUnion()}
    ),
    ranked_first_tests AS (
      SELECT
        org_id,
        patient_id,
        test_at,
        test_date,
        ${attributedLocationSql('location_id')} AS location_id,
        ${firstQualifyingTestRankSql()} AS rn
      FROM hearing_test_events
    ),
    first_hearing_test AS (
      SELECT org_id, patient_id, test_date AS first_test_date, location_id
      FROM ranked_first_tests
      WHERE rn = 1
    ),
    window_new_patients AS (
      SELECT org_id, patient_id, first_test_date, location_id
      FROM first_hearing_test
      WHERE first_test_date >= ?
        AND first_test_date < ?
        ${locationClause}
    ),
    closed_new_patients AS (
      SELECT DISTINCT wnp.org_id, wnp.patient_id
      FROM window_new_patients wnp
      ${newPatientSaleJoin(window).sql}
    )
  `
}

function closeRateBinds(params: VcpPlannerCloseRateParams): unknown[] {
  const binds: unknown[] = [
    ...hearingTestEventsUnionParams(params.orgIds),
    params.window.startDateInclusive,
    params.window.endDateExclusive,
  ]
  if (params.locationIds != null) binds.push(params.locationIds)
  binds.push(...newPatientSaleJoin(params.window).binds)
  return binds
}

/**
 * Raw close-rate numerator/denominator for the window.
 * Attribute each patient to the location of their first qualifying hearing test.
 */
export async function queryCloseRateCounts(
  dataSource: DataSource,
  params: VcpPlannerCloseRateParams,
): Promise<VcpPlannerCloseRateCounts> {
  if (params.orgIds.length === 0) {
    return { newPatientCount: 0, closedCount: 0 }
  }

  const rows = await dataSource.query<CloseRateRow[]>(
    `
    ${sqlCloseRateWindowCtes(params.window, params.locationIds)}
    SELECT
      COUNT(DISTINCT wnp.patient_id) AS newPatientCount,
      COUNT(DISTINCT cnp.patient_id) AS closedCount
    FROM window_new_patients wnp
    LEFT JOIN closed_new_patients cnp
      ON cnp.org_id = wnp.org_id
      AND cnp.patient_id = wnp.patient_id
    `,
    closeRateBinds(params),
  )

  const row = rows[0]
  return {
    newPatientCount: Math.round(Number(row?.newPatientCount ?? 0)) || 0,
    closedCount: Math.round(Number(row?.closedCount ?? 0)) || 0,
  }
}

/** Per-location close-rate counts for snapshot gather. */
export async function queryCloseRateCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerCloseRateLocationCounts[]> {
  if (params.orgIds.length === 0) return []

  const rows = await dataSource.query<CloseRateLocationRow[]>(
    `
    ${sqlCloseRateWindowCtes(params.window)}
    SELECT
      wnp.location_id AS locationId,
      COUNT(DISTINCT wnp.patient_id) AS newPatientCount,
      COUNT(DISTINCT cnp.patient_id) AS closedCount
    FROM window_new_patients wnp
    LEFT JOIN closed_new_patients cnp
      ON cnp.org_id = wnp.org_id
      AND cnp.patient_id = wnp.patient_id
    GROUP BY wnp.location_id
    `,
    [
      ...hearingTestEventsUnionParams(params.orgIds),
      params.window.startDateInclusive,
      params.window.endDateExclusive,
      ...newPatientSaleJoin(params.window).binds,
    ],
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    newPatientCount: Math.round(Number(row.newPatientCount ?? 0)) || 0,
    closedCount: Math.round(Number(row.closedCount ?? 0)) || 0,
  }))
}

export async function queryVcpPlannerCloseRateActuals(
  dataSource: DataSource,
  params: VcpPlannerCloseRateParams,
  reversalRows?: readonly CloseReversalLocationCounts[],
): Promise<VcpPlannerCloseRateActuals> {
  const [counts, reversals] = await Promise.all([
    queryCloseRateCounts(dataSource, params),
    reversalRows ?? queryCloseReversalsByLocation(dataSource, params),
  ])
  const adjusted = applyCloseReversals(
    {
      closeClosedCount: counts.closedCount,
      tnsCount: 0,
      opportunisticOppClosedCount: 0,
      repurchasedCount: 0,
      channelBookedTpaClosedCount: 0,
      channelBookedTpaSoldPrivateCount: 0,
      channelBookedPrivateSoldTpaCount: 0,
    },
    sumLocationReversals(reversals),
  )
  return {
    closeRateActual: parseCloseRatePercent(adjusted.closeClosedCount, counts.newPatientCount),
  }
}
