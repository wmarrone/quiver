import type { DataSource } from 'typeorm'
import { activeLineSql, countableInvoiceSql, haidLineSql } from '@quiver/definitions'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { utcCalendarDate } from '../time/civilDate'
import { attributedLocationId } from './vcpAttributedLocation'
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
export const VISIT_ANCHOR_SQL = 'visit.visit_anchor_at'
export const VISIT_ANCHOR_DATE_SQL = 'visit.visit_anchor_date'
export const AUDG_TYPE_CODE = 'AUDG'

const HEARING_TEST_STATUS_SQL = HEARING_TEST_VISIT_STATUSES.map((s) => `'${s}'`).join(', ')

/**
 * UNION ALL of hearing-test visit rows (AUDG measure or mapped appointment type),
 * scoped to `orgIds`. Use {@link hearingTestEventsUnionParams} to bind the placeholders
 * in the correct order; never hand-build the leading params.
 *
 * Each branch carries visit.id + location_id so callers can attribute the earliest
 * event's location (tie-break: test_at ASC, visit.id ASC).
 */
export function sqlHearingTestEventsUnion(): string {
  const orgScope = ' AND visit.org_id IN (?)'
  return `
    SELECT visit.org_id, visit.patient_id, visit.id AS visit_id,
      visit.location_id AS location_id, ${VISIT_ANCHOR_SQL} AS test_at,
      ${VISIT_ANCHOR_DATE_SQL} AS test_date,
      visit.appointment_type_id AS appointment_type_id
    FROM cdr_visit visit
    INNER JOIN cdr_patient_measure measure ON measure.visit_id = visit.id
      AND measure.org_id = visit.org_id
      AND measure.deactivated_at IS NULL
      AND measure.type_code = '${AUDG_TYPE_CODE}'
    WHERE visit.deactivated_at IS NULL
      AND visit.status IN (${HEARING_TEST_STATUS_SQL})
      AND ${VISIT_ANCHOR_SQL} IS NOT NULL
      ${orgScope}

    UNION ALL

    SELECT visit.org_id, visit.patient_id, visit.id AS visit_id,
      visit.location_id AS location_id, ${VISIT_ANCHOR_SQL} AS test_at,
      ${VISIT_ANCHOR_DATE_SQL} AS test_date,
      visit.appointment_type_id AS appointment_type_id
    FROM cdr_visit visit
    INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
      AND apt.org_id = visit.org_id
      AND apt.deactivated_at IS NULL
      AND apt.quiver_appointment_type_key IN (?)
    WHERE visit.deactivated_at IS NULL
      AND visit.status IN (${HEARING_TEST_STATUS_SQL})
      AND ${VISIT_ANCHOR_SQL} IS NOT NULL
      ${orgScope}
  `
}

/**
 * Ordered bind params for {@link sqlHearingTestEventsUnion}: branch-1 org scope,
 * appointment-type keys, branch-2 org scope. Spread this ahead of any trailing
 * params so the placeholder order can never desync from the SQL.
 */
export function hearingTestEventsUnionParams(
  orgIds: readonly number[],
  hearingTestKeys: readonly string[],
): unknown[] {
  return [orgIds, hearingTestKeys, orgIds]
}

/**
 * Ranks rows of {@link sqlHearingTestEventsUnion} so `rn = 1` is a patient's first
 * qualifying test: the earliest `test_at`, then the lower visit id on a tie. The cohort,
 * close rate and the channel split all pick that same visit and its location.
 */
export function firstQualifyingTestRankSql(extraPartition?: string): string {
  const partition =
    extraPartition != null ? `org_id, patient_id, ${extraPartition}` : 'org_id, patient_id'
  return `ROW_NUMBER() OVER (PARTITION BY ${partition} ORDER BY test_at ASC, visit_id ASC)`
}

/** Earliest hearing-test civil day across org history, as UTC midnight, or null. */
export async function queryEarliestHearingTestAt(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Date | null> {
  if (orgIds.length === 0) {
    return null
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const raw = await dataSource.query<Array<{ testDate: Date | string | null }>>(
    `
    SELECT MIN(test_date) AS testDate
    FROM (
      ${sqlHearingTestEventsUnion()}
    ) hearing_tests
    `,
    hearingTestEventsUnionParams(orgIds, hearingTestKeys),
  )

  const testDateRaw = raw[0]?.testDate
  if (testDateRaw == null) return null
  const testAt = testDateRaw instanceof Date ? testDateRaw : civilDateInstant(String(testDateRaw))
  return Number.isFinite(testAt.getTime()) ? testAt : null
}

export type HearingTestEventParams = {
  orgIds: readonly number[]
  monthStart: Date
  monthEndExclusive: Date
}

export type HearingTestEventRow = {
  patientId: number
  /** Instant of the earliest qualifying event. Ordering only. */
  testAt: Date
  /** Civil appointment date (YYYY-MM-DD) of that event. */
  testDate: string
  /** Attributed location of the earliest qualifying event (null → 0 / unattributed). */
  locationId: number
}

export type ScheduledHearingTestEventRow = {
  patientId: number
  scheduledAt: Date
  /** Civil appointment date (YYYY-MM-DD). */
  testDate: string
  /** Attributed location of the earliest qualifying scheduled visit (null → 0 / unattributed). */
  locationId: number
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

  const raw = await dataSource.query<
    Array<{
      patientId: string | number
      testAt: Date | string
      testDate: Date | string
      locationId: string | number | null
    }>
  >(
    `
    SELECT patientId, testAt, testDate, locationId
    FROM (
      SELECT
        patient_id AS patientId,
        test_at AS testAt,
        test_date AS testDate,
        location_id AS locationId,
        ${firstQualifyingTestRankSql()} AS rn
      FROM (
        ${sqlHearingTestEventsUnion()}
      ) hearing_tests
      WHERE test_date >= ?
        AND test_date < ?
    ) ranked
    WHERE rn = 1
    `,
    [
      ...hearingTestEventsUnionParams(params.orgIds, hearingTestKeys),
      utcCalendarDate(params.monthStart),
      utcCalendarDate(params.monthEndExclusive),
    ],
  )

  return raw.map((row) => ({
    patientId: Number(row.patientId),
    testAt: row.testAt instanceof Date ? row.testAt : new Date(row.testAt),
    testDate: civilDateText(row.testDate),
    locationId: attributedLocationId(row.locationId == null ? null : Number(row.locationId)),
  }))
}

/** Distinct patients whose mapped hearing-test appointment reached arrived, ready, or completed in the UTC month. */
export async function queryScheduledCompletedHearingTestEventsForMonth(
  dataSource: DataSource,
  params: HearingTestEventParams,
): Promise<ScheduledHearingTestEventRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]

  const raw = await dataSource.query<
    Array<{
      patientId: string | number
      scheduledAt: Date | string
      testDate: Date | string
      locationId: string | number | null
    }>
  >(
    `
    SELECT patientId, scheduledAt, testDate, locationId
    FROM (
      SELECT
        visit.patient_id AS patientId,
        visit.scheduled_at AS scheduledAt,
        ${VISIT_ANCHOR_DATE_SQL} AS testDate,
        visit.location_id AS locationId,
        ROW_NUMBER() OVER (
          PARTITION BY visit.patient_id
          ORDER BY visit.scheduled_at ASC, visit.id ASC
        ) AS rn
      FROM cdr_visit visit
      INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
        AND apt.org_id = visit.org_id
        AND apt.deactivated_at IS NULL
        AND apt.quiver_appointment_type_key IN (?)
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (?)
        AND visit.scheduled_at IS NOT NULL
        AND ${VISIT_ANCHOR_DATE_SQL} >= ?
        AND ${VISIT_ANCHOR_DATE_SQL} < ?
    ) ranked
    WHERE rn = 1
    `,
    [
      hearingTestKeys,
      params.orgIds,
      [...HEARING_TEST_VISIT_STATUSES],
      utcCalendarDate(params.monthStart),
      utcCalendarDate(params.monthEndExclusive),
    ],
  )

  return raw.map((row) => ({
    patientId: Number(row.patientId),
    scheduledAt: row.scheduledAt instanceof Date ? row.scheduledAt : new Date(row.scheduledAt),
    testDate: civilDateText(row.testDate),
    locationId: attributedLocationId(row.locationId == null ? null : Number(row.locationId)),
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
    Array<{
      patientId: string | number
      scheduledAt: Date | string
      testDate: Date | string
      locationId: string | number | null
    }>
  >(
    `
    SELECT patientId, scheduledAt, testDate, locationId
    FROM (
      SELECT
        visit.patient_id AS patientId,
        visit.scheduled_at AS scheduledAt,
        ${VISIT_ANCHOR_DATE_SQL} AS testDate,
        visit.location_id AS locationId,
        ROW_NUMBER() OVER (
          PARTITION BY visit.patient_id
          ORDER BY visit.scheduled_at ASC, visit.id ASC
        ) AS rn
      FROM cdr_visit visit
      INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
        AND apt.org_id = visit.org_id
        AND apt.deactivated_at IS NULL
        AND apt.quiver_appointment_type_key IN (?)
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (?)
        AND visit.scheduled_at IS NOT NULL
        AND ${VISIT_ANCHOR_DATE_SQL} >= ?
        AND ${VISIT_ANCHOR_DATE_SQL} < ?
    ) ranked
    WHERE rn = 1
    `,
    [
      hearingTestKeys,
      params.orgIds,
      [...SCHEDULED_HEARING_TEST_VISIT_STATUSES],
      utcCalendarDate(params.monthStart),
      utcCalendarDate(params.monthEndExclusive),
    ],
  )

  return raw.map((row) => ({
    patientId: Number(row.patientId),
    scheduledAt: row.scheduledAt instanceof Date ? row.scheduledAt : new Date(row.scheduledAt),
    testDate: civilDateText(row.testDate),
    locationId: attributedLocationId(row.locationId == null ? null : Number(row.locationId)),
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
      ${sqlHearingTestEventsUnion()}
    ) hearing_tests
    WHERE test_date < ?
    `,
    [...hearingTestEventsUnionParams(orgIds, hearingTestKeys), utcCalendarDate(beforeExclusive)],
  )

  return new Set(raw.map((row) => Number(row.patientId)))
}

function civilDateText(value: Date | string): string {
  if (value instanceof Date) return utcCalendarDate(value)
  return value.slice(0, 10)
}

function civilDateInstant(isoDate: string): Date {
  return new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`)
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
  events: readonly { patientId: number; testDate: string }[],
): Promise<Set<number>> {
  if (orgIds.length === 0 || events.length === 0) {
    return new Set()
  }

  const repurchasePatientIds = new Set<number>()
  for (const event of events) {
    const cutoff = subtractUtcYears(civilDateInstant(event.testDate), REPURCHASE_LOOKBACK_YEARS)
    const lastPurchaseAtRows = await dataSource.query<Array<{ issuedAt: Date | string | null }>>(
      `
      SELECT MAX(invoice.issued_at) AS issuedAt
      FROM cdr_invoice invoice
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND ${activeLineSql('line')}
        AND ${haidLineSql('line')}
      WHERE invoice.org_id IN (?)
        AND invoice.patient_id = ?
        AND ${countableInvoiceSql('invoice')}
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at < ?
      `,
      [orgIds, event.patientId, event.testDate],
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
