import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { ACTIVE_DATABASE_VISIT_STATUSES } from './vcpPlannerActiveDatabaseActuals'

export const HEARING_TEST_VISIT_STATUSES = ACTIVE_DATABASE_VISIT_STATUSES
/** Visits that were on the schedule (includes no-shows; excludes canceled/rescheduled/draft). */
export const SCHEDULED_HEARING_TEST_VISIT_STATUSES = [
  'confirmed',
  'unconfirmed',
  'arrived',
  'ready',
  'completed',
  'no_show',
] as const
export const VISIT_ANCHOR_SQL = 'COALESCE(visit.scheduled_at, visit.started_at)'
const AUDG_TYPE_CODE = 'AUDG'

export type HearingTestEventParams = {
  orgIds: readonly number[]
  monthStart: Date
  monthEndExclusive: Date
}

export type HearingTestEventRow = {
  patientId: number
  testAt: Date
}

export type ScheduledHearingTestEventRow = {
  patientId: number
  scheduledAt: Date
}

/** Distinct patients with earliest hearing-test visit anchor in the UTC month. */
export async function queryHearingTestEventsForMonth(
  dataSource: DataSource,
  params: HearingTestEventParams,
): Promise<HearingTestEventRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]

  const raw = await dataSource.query<Array<{ patientId: string | number; testAt: Date | string }>>(
    `
    SELECT patient_id AS patientId, MIN(test_at) AS testAt
    FROM (
      SELECT visit.patient_id, ${VISIT_ANCHOR_SQL} AS test_at
      FROM cdr_visit visit
      INNER JOIN cdr_patient_measure measure ON measure.visit_id = visit.id
        AND measure.org_id = visit.org_id
        AND measure.deactivated_at IS NULL
        AND measure.type_code = ?
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (?)
        AND ${VISIT_ANCHOR_SQL} IS NOT NULL
        AND ${VISIT_ANCHOR_SQL} >= ?
        AND ${VISIT_ANCHOR_SQL} < ?

      UNION ALL

      SELECT visit.patient_id, ${VISIT_ANCHOR_SQL} AS test_at
      FROM cdr_visit visit
      INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
        AND apt.org_id = visit.org_id
        AND apt.deactivated_at IS NULL
        AND apt.quiver_appointment_type_key IN (?)
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (?)
        AND ${VISIT_ANCHOR_SQL} IS NOT NULL
        AND ${VISIT_ANCHOR_SQL} >= ?
        AND ${VISIT_ANCHOR_SQL} < ?
    ) hearing_tests
    GROUP BY patient_id
    `,
    [
      AUDG_TYPE_CODE,
      params.orgIds,
      [...HEARING_TEST_VISIT_STATUSES],
      params.monthStart,
      params.monthEndExclusive,
      hearingTestKeys,
      params.orgIds,
      [...HEARING_TEST_VISIT_STATUSES],
      params.monthStart,
      params.monthEndExclusive,
    ],
  )

  return raw.map((row) => ({
    patientId: Number(row.patientId),
    testAt: row.testAt instanceof Date ? row.testAt : new Date(row.testAt),
  }))
}

/** Distinct patients with earliest mapped hearing-test appointment scheduled in the UTC month. */
export async function queryScheduledHearingTestEventsForMonth(
  dataSource: DataSource,
  params: HearingTestEventParams,
): Promise<ScheduledHearingTestEventRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]

  const raw = await dataSource.query<
    Array<{ patientId: string | number; scheduledAt: Date | string }>
  >(
    `
    SELECT visit.patient_id AS patientId, MIN(visit.scheduled_at) AS scheduledAt
    FROM cdr_visit visit
    INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
      AND apt.org_id = visit.org_id
      AND apt.deactivated_at IS NULL
      AND apt.quiver_appointment_type_key IN (?)
    WHERE visit.org_id IN (?)
      AND visit.deactivated_at IS NULL
      AND visit.status IN (?)
      AND visit.scheduled_at IS NOT NULL
      AND visit.scheduled_at >= ?
      AND visit.scheduled_at < ?
    GROUP BY visit.patient_id
    `,
    [
      hearingTestKeys,
      params.orgIds,
      [...SCHEDULED_HEARING_TEST_VISIT_STATUSES],
      params.monthStart,
      params.monthEndExclusive,
    ],
  )

  return raw.map((row) => ({
    patientId: Number(row.patientId),
    scheduledAt: row.scheduledAt instanceof Date ? row.scheduledAt : new Date(row.scheduledAt),
  }))
}

export async function patientIdsWithPriorHearingTest(
  dataSource: DataSource,
  orgIds: readonly number[],
  beforeExclusive: Date,
): Promise<Set<number>> {
  if (orgIds.length === 0) {
    return new Set()
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const raw = await dataSource.query<Array<{ patientId: string | number }>>(
    `
    SELECT DISTINCT patient_id AS patientId
    FROM (
      SELECT visit.patient_id, ${VISIT_ANCHOR_SQL} AS test_at
      FROM cdr_visit visit
      INNER JOIN cdr_patient_measure measure ON measure.visit_id = visit.id
        AND measure.org_id = visit.org_id
        AND measure.deactivated_at IS NULL
        AND measure.type_code = ?
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (?)
        AND ${VISIT_ANCHOR_SQL} IS NOT NULL
        AND ${VISIT_ANCHOR_SQL} < ?

      UNION ALL

      SELECT visit.patient_id, ${VISIT_ANCHOR_SQL} AS test_at
      FROM cdr_visit visit
      INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
        AND apt.org_id = visit.org_id
        AND apt.deactivated_at IS NULL
        AND apt.quiver_appointment_type_key IN (?)
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (?)
        AND ${VISIT_ANCHOR_SQL} IS NOT NULL
        AND ${VISIT_ANCHOR_SQL} < ?
    ) hearing_tests
    `,
    [
      AUDG_TYPE_CODE,
      orgIds,
      [...HEARING_TEST_VISIT_STATUSES],
      beforeExclusive,
      hearingTestKeys,
      orgIds,
      [...HEARING_TEST_VISIT_STATUSES],
      beforeExclusive,
    ],
  )

  return new Set(raw.map((row) => Number(row.patientId)))
}

export function subtractUtcYears(date: Date, years: number): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear() - years, date.getUTCMonth(), date.getUTCDate(), 0, 0, 0, 0),
  )
}

export const REPURCHASE_LOOKBACK_YEARS = 4

export async function patientIdsInRepurchaseCohortForEvents(
  dataSource: DataSource,
  orgIds: readonly number[],
  events: readonly HearingTestEventRow[],
): Promise<Set<number>> {
  if (orgIds.length === 0 || events.length === 0) {
    return new Set()
  }

  const repurchasePatientIds = new Set<number>()
  for (const event of events) {
    const cutoff = subtractUtcYears(event.testAt, REPURCHASE_LOOKBACK_YEARS)
    const lastPurchaseAtRows = await dataSource.query<Array<{ issuedAt: Date | string | null }>>(
      `
      SELECT MAX(invoice.issued_at) AS issuedAt
      FROM cdr_invoice invoice
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
      WHERE invoice.org_id IN (?)
        AND invoice.patient_id = ?
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at < ?
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      `,
      [orgIds, event.patientId, event.testAt],
    )
    const issuedAtRaw = lastPurchaseAtRows[0]?.issuedAt
    if (issuedAtRaw == null) {
      continue
    }
    const issuedAt = issuedAtRaw instanceof Date ? issuedAtRaw : new Date(issuedAtRaw)
    if (issuedAt <= cutoff) {
      repurchasePatientIds.add(event.patientId)
    }
  }

  return repurchasePatientIds
}
