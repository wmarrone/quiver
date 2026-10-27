import type { DataSource } from 'typeorm'
import {
  activeLineSql,
  countableInvoiceSql,
  haidLineSql,
  testingAppointmentTypeSql,
} from '@quiver/definitions'
import { utcCalendarDate } from '../time/civilDate'
import { chunkRows } from '../metrics/queryChunks'
import { firstQualifyingTestRankSql } from '../metrics/firstQualifyingTest'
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
      AND ${testingAppointmentTypeSql('apt')}
    WHERE visit.deactivated_at IS NULL
      AND visit.status IN (${HEARING_TEST_STATUS_SQL})
      AND ${VISIT_ANCHOR_SQL} IS NOT NULL
      ${orgScope}
  `
}

/**
 * Ordered bind params for {@link sqlHearingTestEventsUnion}: the org scope of each
 * branch. Spread this ahead of any trailing params so the placeholder order can never
 * desync from the SQL.
 */
export function hearingTestEventsUnionParams(orgIds: readonly number[]): unknown[] {
  return [orgIds, orgIds]
}

/**
 * Rank over the union alone. Callers that join appointment types or candidate
 * invoices must use this derived table: `org_id` and `patient_id` are ambiguous
 * once those tables are in the same SELECT.
 */
export function sqlRankedHearingTestEvents(): string {
  return `
    SELECT hearing_tests.*, ${firstQualifyingTestRankSql()} AS rn
    FROM (
      ${sqlHearingTestEventsUnion()}
    ) hearing_tests
  `
}

/** Earliest hearing-test visit date across org history, as UTC midnight, or null. */
export async function queryEarliestHearingTestAt(
  dataSource: DataSource,
  orgIds: readonly number[],
): Promise<Date | null> {
  if (orgIds.length === 0) {
    return null
  }

  const raw = await dataSource.query<Array<{ testDate: Date | string | null }>>(
    `
    SELECT MIN(test_date) AS testDate
    FROM (
      ${sqlHearingTestEventsUnion()}
    ) hearing_tests
    `,
    hearingTestEventsUnionParams(orgIds),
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
  /** Visit date (YYYY-MM-DD) of that event. */
  testDate: string
  /** Attributed location of the earliest qualifying event (null → 0 / unattributed). */
  locationId: number
}

export type ScheduledHearingTestEventRow = {
  patientId: number
  scheduledAt: Date
  /** Visit date (YYYY-MM-DD). */
  testDate: string
  /** Attributed location of the earliest qualifying scheduled visit (null → 0 / unattributed). */
  locationId: number
}

/** Distinct patients whose earliest qualifying test falls in the calendar month of `visit_anchor_date`. */
export async function queryHearingTestEventsForMonth(
  dataSource: DataSource,
  params: HearingTestEventParams,
): Promise<HearingTestEventRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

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
      ...hearingTestEventsUnionParams(params.orgIds),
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

/**
 * Distinct patients whose testing appointment reached arrived, ready, or completed, bucketed
 * by the calendar month of `visit_anchor_date`.
 */
export async function queryScheduledCompletedHearingTestEventsForMonth(
  dataSource: DataSource,
  params: HearingTestEventParams,
): Promise<ScheduledHearingTestEventRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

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
        AND ${testingAppointmentTypeSql('apt')}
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

/** Each patient's earliest testing appointment scheduled in the calendar month of `visit_anchor_date`. */
export async function queryScheduledHearingTestEventsForMonth(
  dataSource: DataSource,
  params: HearingTestEventParams,
): Promise<ScheduledHearingTestEventRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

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
        AND ${testingAppointmentTypeSql('apt')}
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

  const raw = await dataSource.query<Array<{ patientId: string | number }>>(
    `
    SELECT DISTINCT patient_id AS patientId
    FROM (
      ${sqlHearingTestEventsUnion()}
    ) hearing_tests
    WHERE test_date < ?
    `,
    [...hearingTestEventsUnionParams(orgIds), utcCalendarDate(beforeExclusive)],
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

/**
 * One query for every event. A key is `patientId|testDate` when that test date
 * has a most recent prior hearing-aid purchase at least four years before the
 * test, and that purchase was not returned before the test day.
 */
export async function repurchaseEventKeysForEvents(
  dataSource: DataSource,
  orgIds: readonly number[],
  events: readonly { patientId: number; testDate: string }[],
): Promise<Set<string>> {
  if (orgIds.length === 0 || events.length === 0) return new Set()
  const keys = new Set<string>()
  for (const chunk of chunkRows(events, 2)) {
    const selects = chunk.map(() => 'SELECT ? AS patient_id, ? AS test_date').join(' UNION ALL ')
    const binds: unknown[] = []
    for (const event of chunk) binds.push(event.patientId, event.testDate.slice(0, 10))
    binds.push([...orgIds])
    const rows = await dataSource.query<
      Array<{ patientId: number; testDate: string | Date; issuedAt: Date | string | null }>
    >(
      `
      SELECT ev.patient_id AS patientId, ev.test_date AS testDate, MAX(invoice.issued_at) AS issuedAt
      FROM (${selects}) ev
      LEFT JOIN cdr_invoice invoice
        ON invoice.patient_id = ev.patient_id
        AND invoice.org_id IN (?)
        AND ${countableInvoiceSql('invoice')}
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at < ev.test_date
        AND EXISTS (
          SELECT 1 FROM cdr_line_item line
          WHERE line.invoice_id = invoice.id
            AND line.org_id = invoice.org_id
            AND ${activeLineSql('line')}
            AND ${haidLineSql('line')}
            AND (line.returned_at IS NULL OR line.returned_at >= ev.test_date)
        )
      GROUP BY ev.patient_id, ev.test_date
      `,
      binds,
    )
    for (const row of rows) {
      if (row.issuedAt == null) continue
      const testDate =
        row.testDate instanceof Date
          ? row.testDate.toISOString().slice(0, 10)
          : String(row.testDate).slice(0, 10)
      const issuedAt = row.issuedAt instanceof Date ? row.issuedAt : new Date(row.issuedAt)
      const cutoff = subtractUtcYears(civilDateInstant(testDate), REPURCHASE_LOOKBACK_YEARS)
      if (issuedAt <= cutoff) keys.add(`${Number(row.patientId)}|${testDate}`)
    }
  }
  return keys
}

export async function patientIdsInRepurchaseCohortForEvents(
  dataSource: DataSource,
  orgIds: readonly number[],
  events: readonly { patientId: number; testDate: string }[],
): Promise<Set<number>> {
  const keys = await repurchaseEventKeysForEvents(dataSource, orgIds, events)
  const ids = new Set<number>()
  for (const key of keys) ids.add(Number(key.slice(0, key.indexOf('|'))))
  return ids
}
