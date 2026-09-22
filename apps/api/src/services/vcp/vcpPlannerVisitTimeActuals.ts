import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  hearingTestEventsUnionParams,
  sqlHearingTestEventsUnion,
  VISIT_ANCHOR_DATE_SQL,
  VISIT_ANCHOR_SQL,
} from './vcpHearingTestEvents'
import { managedCareInvoiceCondition } from './vcpManagedCare'
import type { TrailingMonthWindow } from './vcpTrailingWindow'
import {
  NEW_PATIENT_TIME_ON_DAYS,
  sqlVisitTimeEligibleStatuses,
  VISIT_DURATION_MINUTES_SQL,
} from './vcpVisitDuration'

export type VcpPlannerVisitTimeParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerVisitTimeActuals = {
  minutesSpentExistingActual: number | null
  /**
   * Distinct existing patients actually seen in the window (visit-time denominator).
   * Far smaller than the 18-month active database; used to calibrate the projection's
   * existing-visit load (`existingSeenRate`). Null when no qualifying patients.
   */
  existingPatientsSeenActual: number | null
  minutesSpentNewHelpedActual: number | null
  minutesSpentNewNotHelpedActual: number | null
  /** Average minutes for helped new patients whose qualifying HAID invoice is managed-care. */
  minutesSpentTpaHelpedActual: number | null
}

/**
 * Location-grained visit-time numerators/denominators.
 * Practice averages = pooled ratio (sum minutes / sum patients), not average-of-averages.
 * Each patient attributes to their last-seen location in the window.
 */
export type VisitTimeLocationRow = {
  locationId: number
  existingMinutes: number
  existingPatients: number
  newHelpedMinutes: number
  newHelpedPatients: number
  newNotHelpedMinutes: number
  newNotHelpedPatients: number
  tpaHelpedMinutes: number
  tpaHelpedPatients: number
}

type VisitTimeLocationSqlRow = {
  locationId: string | number | null
  existingMinutes: string | number | null
  existingPatients: string | number | null
  newHelpedMinutes: string | number | null
  newHelpedPatients: string | number | null
  newNotHelpedMinutes: string | number | null
  newNotHelpedPatients: string | number | null
  tpaHelpedMinutes: string | number | null
  tpaHelpedPatients: string | number | null
}

function parseNonNegative(value: string | number | null | undefined): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Pooled average minutes: round(sumMinutes / sumPatients), or null when no patients. */
export function computeVisitTimeAverage(totalMinutes: number, patientCount: number): number | null {
  if (patientCount <= 0) {
    return null
  }
  return Math.round(totalMinutes / patientCount)
}

export async function queryVisitTimeByLocation(
  dataSource: DataSource,
  params: VcpPlannerVisitTimeParams,
): Promise<VisitTimeLocationRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const eligibleStatuses = sqlVisitTimeEligibleStatuses()
  const managedCareCondition = managedCareInvoiceCondition('invoice')

  const rows = await dataSource.query<VisitTimeLocationSqlRow[]>(
    `
    WITH hearing_test_events AS (
      ${sqlHearingTestEventsUnion()}
    ),
    first_hearing_test AS (
      SELECT org_id, patient_id, MIN(test_date) AS first_test_date
      FROM hearing_test_events
      GROUP BY org_id, patient_id
    ),
    window_visits AS (
      SELECT
        visit.id AS visit_id,
        visit.org_id,
        visit.patient_id,
        ${attributedLocationSql('visit.location_id')} AS location_id,
        ${VISIT_ANCHOR_SQL} AS visit_anchor,
        ${VISIT_ANCHOR_DATE_SQL} AS visit_anchor_date,
        ${VISIT_DURATION_MINUTES_SQL} AS duration_minutes
      FROM cdr_visit visit
      LEFT JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
        AND apt.org_id = visit.org_id
        AND apt.deactivated_at IS NULL
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.provider_ehr_user_id IS NOT NULL
        AND visit.status IN (${eligibleStatuses})
        AND ${VISIT_ANCHOR_DATE_SQL} IS NOT NULL
        AND ${VISIT_ANCHOR_DATE_SQL} >= ?
        AND ${VISIT_ANCHOR_DATE_SQL} < ?
        AND ${VISIT_DURATION_MINUTES_SQL} IS NOT NULL
        AND ${VISIT_DURATION_MINUTES_SQL} > 0
    ),
    last_seen_location AS (
      SELECT org_id, patient_id, location_id
      FROM (
        SELECT
          org_id,
          patient_id,
          location_id,
          ROW_NUMBER() OVER (
            PARTITION BY org_id, patient_id
            ORDER BY visit_anchor DESC, visit_id DESC
          ) AS rn
        FROM window_visits
      ) ranked
      WHERE rn = 1
    ),
    classified_visits AS (
      SELECT
        wv.org_id,
        wv.patient_id,
        wv.duration_minutes,
        CASE
          WHEN fht.first_test_date IS NOT NULL
            AND wv.visit_anchor_date >= fht.first_test_date
            AND wv.visit_anchor_date < DATE_ADD(fht.first_test_date, INTERVAL ? DAY)
          THEN 1
          ELSE 0
        END AS is_new_patient_window
      FROM window_visits wv
      LEFT JOIN first_hearing_test fht
        ON fht.org_id = wv.org_id
        AND fht.patient_id = wv.patient_id
    ),
    patient_helped AS (
      SELECT DISTINCT fht.org_id, fht.patient_id
      FROM first_hearing_test fht
      INNER JOIN cdr_invoice invoice ON invoice.org_id = fht.org_id
        AND invoice.patient_id = fht.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= fht.first_test_date
        AND invoice.issued_at < DATE_ADD(fht.first_test_date, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    ),
    patient_tpa_helped AS (
      SELECT DISTINCT fht.org_id, fht.patient_id
      FROM first_hearing_test fht
      INNER JOIN cdr_invoice invoice ON invoice.org_id = fht.org_id
        AND invoice.patient_id = fht.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= fht.first_test_date
        AND invoice.issued_at < DATE_ADD(fht.first_test_date, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
        AND ${managedCareCondition}
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    ),
    patient_totals AS (
      SELECT
        cv.org_id,
        cv.patient_id,
        lsl.location_id,
        cv.is_new_patient_window,
        CASE WHEN ph.patient_id IS NOT NULL THEN 1 ELSE 0 END AS is_helped,
        CASE WHEN pth.patient_id IS NOT NULL THEN 1 ELSE 0 END AS is_tpa_helped,
        SUM(cv.duration_minutes) AS total_minutes
      FROM classified_visits cv
      INNER JOIN last_seen_location lsl
        ON lsl.org_id = cv.org_id
        AND lsl.patient_id = cv.patient_id
      LEFT JOIN patient_helped ph
        ON ph.org_id = cv.org_id
        AND ph.patient_id = cv.patient_id
      LEFT JOIN patient_tpa_helped pth
        ON pth.org_id = cv.org_id
        AND pth.patient_id = cv.patient_id
      GROUP BY
        cv.org_id,
        cv.patient_id,
        lsl.location_id,
        cv.is_new_patient_window,
        is_helped,
        is_tpa_helped
    )
    SELECT
      pt.location_id AS locationId,
      COALESCE(SUM(CASE WHEN pt.is_new_patient_window = 0 THEN pt.total_minutes END), 0)
        AS existingMinutes,
      COUNT(CASE WHEN pt.is_new_patient_window = 0 THEN 1 END) AS existingPatients,
      COALESCE(SUM(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_helped = 1
        THEN pt.total_minutes
      END), 0) AS newHelpedMinutes,
      COUNT(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_helped = 1
        THEN 1
      END) AS newHelpedPatients,
      COALESCE(SUM(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_helped = 0
        THEN pt.total_minutes
      END), 0) AS newNotHelpedMinutes,
      COUNT(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_helped = 0
        THEN 1
      END) AS newNotHelpedPatients,
      COALESCE(SUM(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_tpa_helped = 1
        THEN pt.total_minutes
      END), 0) AS tpaHelpedMinutes,
      COUNT(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_tpa_helped = 1
        THEN 1
      END) AS tpaHelpedPatients
    FROM patient_totals pt
    GROUP BY pt.location_id
    `,
    [
      ...hearingTestEventsUnionParams(params.orgIds, hearingTestKeys),
      params.orgIds,
      params.window.startDateInclusive,
      params.window.endDateExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
      NEW_PATIENT_TIME_ON_DAYS,
      NEW_PATIENT_TIME_ON_DAYS,
    ],
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    existingMinutes: parseNonNegative(row.existingMinutes),
    existingPatients: parseNonNegative(row.existingPatients),
    newHelpedMinutes: parseNonNegative(row.newHelpedMinutes),
    newHelpedPatients: parseNonNegative(row.newHelpedPatients),
    newNotHelpedMinutes: parseNonNegative(row.newNotHelpedMinutes),
    newNotHelpedPatients: parseNonNegative(row.newNotHelpedPatients),
    tpaHelpedMinutes: parseNonNegative(row.tpaHelpedMinutes),
    tpaHelpedPatients: parseNonNegative(row.tpaHelpedPatients),
  }))
}

export async function queryVcpPlannerVisitTimeActuals(
  dataSource: DataSource,
  params: VcpPlannerVisitTimeParams,
): Promise<VcpPlannerVisitTimeActuals> {
  const byLocation = await queryVisitTimeByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))

  const existingMinutes = scoped.reduce((sum, row) => sum + row.existingMinutes, 0)
  const existingPatients = scoped.reduce((sum, row) => sum + row.existingPatients, 0)
  const newHelpedMinutes = scoped.reduce((sum, row) => sum + row.newHelpedMinutes, 0)
  const newHelpedPatients = scoped.reduce((sum, row) => sum + row.newHelpedPatients, 0)
  const newNotHelpedMinutes = scoped.reduce((sum, row) => sum + row.newNotHelpedMinutes, 0)
  const newNotHelpedPatients = scoped.reduce((sum, row) => sum + row.newNotHelpedPatients, 0)
  const tpaHelpedMinutes = scoped.reduce((sum, row) => sum + row.tpaHelpedMinutes, 0)
  const tpaHelpedPatients = scoped.reduce((sum, row) => sum + row.tpaHelpedPatients, 0)

  return {
    minutesSpentExistingActual: computeVisitTimeAverage(existingMinutes, existingPatients),
    existingPatientsSeenActual: existingPatients > 0 ? existingPatients : null,
    minutesSpentNewHelpedActual: computeVisitTimeAverage(newHelpedMinutes, newHelpedPatients),
    minutesSpentNewNotHelpedActual: computeVisitTimeAverage(
      newNotHelpedMinutes,
      newNotHelpedPatients,
    ),
    minutesSpentTpaHelpedActual: computeVisitTimeAverage(tpaHelpedMinutes, tpaHelpedPatients),
  }
}
