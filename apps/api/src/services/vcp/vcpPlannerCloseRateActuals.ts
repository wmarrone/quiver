import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { hearingTestEventsUnionParams, sqlHearingTestEventsUnion } from './vcpHearingTestEvents'
import type { TrailingMonthWindow } from './vcpTrailingWindow'
import { NEW_PATIENT_TIME_ON_DAYS } from './vcpVisitDuration'

export type VcpPlannerCloseRateParams = {
  orgIds: number[]
  window: TrailingMonthWindow
}

export type VcpPlannerCloseRateActuals = {
  closeRateActual: number | null
}

type CloseRateRow = {
  newPatientCount: string | number | null
  closedCount: string | number | null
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

export async function queryVcpPlannerCloseRateActuals(
  dataSource: DataSource,
  params: VcpPlannerCloseRateParams,
): Promise<VcpPlannerCloseRateActuals> {
  if (params.orgIds.length === 0) {
    return { closeRateActual: null }
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]

  const rows = await dataSource.query<CloseRateRow[]>(
    `
    WITH hearing_test_events AS (
      ${sqlHearingTestEventsUnion()}
    ),
    first_hearing_test AS (
      SELECT org_id, patient_id, MIN(test_at) AS first_test_at
      FROM hearing_test_events
      GROUP BY org_id, patient_id
    ),
    window_new_patients AS (
      SELECT org_id, patient_id, first_test_at
      FROM first_hearing_test
      WHERE first_test_at >= ?
        AND first_test_at < ?
    ),
    closed_new_patients AS (
      SELECT DISTINCT wnp.org_id, wnp.patient_id
      FROM window_new_patients wnp
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wnp.org_id
        AND invoice.patient_id = wnp.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wnp.first_test_at
        AND invoice.issued_at < DATE_ADD(wnp.first_test_at, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
    SELECT
      COUNT(DISTINCT wnp.patient_id) AS newPatientCount,
      COUNT(DISTINCT cnp.patient_id) AS closedCount
    FROM window_new_patients wnp
    LEFT JOIN closed_new_patients cnp
      ON cnp.org_id = wnp.org_id
      AND cnp.patient_id = wnp.patient_id
    `,
    [
      ...hearingTestEventsUnionParams(params.orgIds, hearingTestKeys),
      params.window.startInclusive,
      params.window.endExclusive,
      NEW_PATIENT_TIME_ON_DAYS,
    ],
  )

  const row = rows[0]
  return {
    closeRateActual: parseCloseRatePercent(row?.closedCount, row?.newPatientCount),
  }
}
