import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import {
  hearingTestEventsUnionParams,
  sqlHearingTestEventsUnion,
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
}

export type VcpPlannerVisitTimeActuals = {
  minutesSpentExistingActual: number | null
  minutesSpentNewHelpedActual: number | null
  minutesSpentNewNotHelpedActual: number | null
  /** Average minutes for helped new patients whose qualifying HAID invoice is managed-care. */
  minutesSpentTpaHelpedActual: number | null
}

type VisitTimeRow = {
  minutesSpentExisting: string | number | null
  minutesSpentNewHelped: string | number | null
  minutesSpentNewNotHelped: string | number | null
  minutesSpentTpaHelped: string | number | null
}

function parseRoundedAverage(value: string | number | null | undefined): number | null {
  if (value == null) {
    return null
  }
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n) : null
}

export async function queryVcpPlannerVisitTimeActuals(
  dataSource: DataSource,
  params: VcpPlannerVisitTimeParams,
): Promise<VcpPlannerVisitTimeActuals> {
  if (params.orgIds.length === 0) {
    return {
      minutesSpentExistingActual: null,
      minutesSpentNewHelpedActual: null,
      minutesSpentNewNotHelpedActual: null,
      minutesSpentTpaHelpedActual: null,
    }
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const eligibleStatuses = sqlVisitTimeEligibleStatuses()
  const managedCareCondition = managedCareInvoiceCondition('invoice')

  const rows = await dataSource.query<VisitTimeRow[]>(
    `
    WITH hearing_test_events AS (
      ${sqlHearingTestEventsUnion()}
    ),
    first_hearing_test AS (
      SELECT org_id, patient_id, MIN(test_at) AS first_test_at
      FROM hearing_test_events
      GROUP BY org_id, patient_id
    ),
    window_visits AS (
      SELECT
        visit.org_id,
        visit.patient_id,
        ${VISIT_ANCHOR_SQL} AS visit_anchor,
        ${VISIT_DURATION_MINUTES_SQL} AS duration_minutes
      FROM cdr_visit visit
      LEFT JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
        AND apt.org_id = visit.org_id
        AND apt.deactivated_at IS NULL
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.provider_ehr_user_id IS NOT NULL
        AND visit.status IN (${eligibleStatuses})
        AND ${VISIT_ANCHOR_SQL} IS NOT NULL
        AND ${VISIT_ANCHOR_SQL} >= ?
        AND ${VISIT_ANCHOR_SQL} < ?
        AND ${VISIT_DURATION_MINUTES_SQL} IS NOT NULL
        AND ${VISIT_DURATION_MINUTES_SQL} > 0
    ),
    classified_visits AS (
      SELECT
        wv.org_id,
        wv.patient_id,
        wv.duration_minutes,
        CASE
          WHEN fht.first_test_at IS NOT NULL
            AND wv.visit_anchor >= fht.first_test_at
            AND wv.visit_anchor < DATE_ADD(fht.first_test_at, INTERVAL ? DAY)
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
        AND invoice.issued_at >= fht.first_test_at
        AND invoice.issued_at < DATE_ADD(fht.first_test_at, INTERVAL ? DAY)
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
        AND invoice.issued_at >= fht.first_test_at
        AND invoice.issued_at < DATE_ADD(fht.first_test_at, INTERVAL ? DAY)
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
        cv.is_new_patient_window,
        CASE WHEN ph.patient_id IS NOT NULL THEN 1 ELSE 0 END AS is_helped,
        CASE WHEN pth.patient_id IS NOT NULL THEN 1 ELSE 0 END AS is_tpa_helped,
        SUM(cv.duration_minutes) AS total_minutes
      FROM classified_visits cv
      LEFT JOIN patient_helped ph
        ON ph.org_id = cv.org_id
        AND ph.patient_id = cv.patient_id
      LEFT JOIN patient_tpa_helped pth
        ON pth.org_id = cv.org_id
        AND pth.patient_id = cv.patient_id
      GROUP BY cv.org_id, cv.patient_id, cv.is_new_patient_window, is_helped, is_tpa_helped
    )
    SELECT
      AVG(CASE WHEN pt.is_new_patient_window = 0 THEN pt.total_minutes END) AS minutesSpentExisting,
      AVG(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_helped = 1
        THEN pt.total_minutes
      END) AS minutesSpentNewHelped,
      AVG(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_helped = 0
        THEN pt.total_minutes
      END) AS minutesSpentNewNotHelped,
      AVG(CASE
        WHEN pt.is_new_patient_window = 1 AND pt.is_tpa_helped = 1
        THEN pt.total_minutes
      END) AS minutesSpentTpaHelped
    FROM patient_totals pt
    `,
    [
      ...hearingTestEventsUnionParams(params.orgIds, hearingTestKeys),
      params.orgIds,
      params.window.startInclusive,
      params.window.endExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
      NEW_PATIENT_TIME_ON_DAYS,
      NEW_PATIENT_TIME_ON_DAYS,
    ],
  )

  const row = rows[0]
  return {
    minutesSpentExistingActual: parseRoundedAverage(row?.minutesSpentExisting),
    minutesSpentNewHelpedActual: parseRoundedAverage(row?.minutesSpentNewHelped),
    minutesSpentNewNotHelpedActual: parseRoundedAverage(row?.minutesSpentNewNotHelped),
    minutesSpentTpaHelpedActual: parseRoundedAverage(row?.minutesSpentTpaHelped),
  }
}
