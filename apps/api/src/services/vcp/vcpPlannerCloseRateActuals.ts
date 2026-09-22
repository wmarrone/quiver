import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { attributedLocationSql } from './vcpAttributedLocation'
import { hearingTestEventsUnionParams, sqlHearingTestEventsUnion } from './vcpHearingTestEvents'
import type { TrailingMonthWindow } from './vcpTrailingWindow'
import { NEW_PATIENT_TIME_ON_DAYS } from './vcpVisitDuration'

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

/**
 * Ranked first hearing test per patient (includes attributed location).
 * Prefer ROW_NUMBER over MIN(test_at) so location is unambiguous on ties.
 */
function sqlCloseRateWindowCtes(locationIds?: number[]): string {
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
        ROW_NUMBER() OVER (
          PARTITION BY org_id, patient_id
          ORDER BY test_at ASC, visit_id ASC
        ) AS rn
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
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wnp.org_id
        AND invoice.patient_id = wnp.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wnp.first_test_date
        AND invoice.issued_at < DATE_ADD(wnp.first_test_date, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
  `
}

function closeRateBinds(params: VcpPlannerCloseRateParams): unknown[] {
  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const binds: unknown[] = [
    ...hearingTestEventsUnionParams(params.orgIds, hearingTestKeys),
    params.window.startDateInclusive,
    params.window.endDateExclusive,
  ]
  if (params.locationIds != null) binds.push(params.locationIds)
  binds.push(NEW_PATIENT_TIME_ON_DAYS)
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
    ${sqlCloseRateWindowCtes(params.locationIds)}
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

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const rows = await dataSource.query<CloseRateLocationRow[]>(
    `
    ${sqlCloseRateWindowCtes()}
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
      ...hearingTestEventsUnionParams(params.orgIds, hearingTestKeys),
      params.window.startDateInclusive,
      params.window.endDateExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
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
): Promise<VcpPlannerCloseRateActuals> {
  const counts = await queryCloseRateCounts(dataSource, params)
  return {
    closeRateActual: parseCloseRatePercent(counts.closedCount, counts.newPatientCount),
  }
}
