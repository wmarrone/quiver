import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { attributedLocationSql } from './vcpAttributedLocation'
import { hearingTestEventsUnionParams, sqlHearingTestEventsUnion } from './vcpHearingTestEvents'
import { ensureOrgCohortMonths } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import { NEW_PATIENT_TIME_ON_DAYS } from './vcpVisitDuration'

export type VcpPlannerOpportunisticTestingParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerOpportunisticTestingActuals = {
  opportunisticOppCountActual: number | null
  opportunisticOppClosedCountActual: number | null
}

export type VcpPlannerOpportunisticTestingLocationCount = {
  locationId: number
  opportunisticCount: number
  opportunisticClosedCount: number
}

type OpportunisticCountRow = {
  opportunisticOppCount: string | number | null
  opportunisticOppClosedCount: string | number | null
}

type OpportunisticLocationRow = {
  locationId: number | string
  opportunisticCount: string | number | null
  opportunisticClosedCount: string | number | null
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function parseCount(value: string | number | null | undefined): number {
  const count = Number(value)
  return Number.isFinite(count) ? Math.round(count) || 0 : 0
}

/**
 * Completed patient opportunities whose anchoring hearing-test event was not a
 * mapped testing / test_and_fit appointment type (AUDG on a non-testing visit,
 * including null/unmapped types). Closed = opportunistic opp with HAID sale
 * within 90 days of test_date (close-rate convention).
 *
 * Classifies from {@link sqlHearingTestEventsUnion} (carries appointment_type_id)
 * rather than rejoining cohort `test_date` to `cdr_visit.visit_anchor_at`.
 */
function sqlOpportunisticTestingCtes(monthsLength: number, locationIds?: number[]): string {
  const locationClause = locationIds != null ? 'AND emt.location_id IN (?)' : ''
  return `
    WITH hearing_test_events AS (
      ${sqlHearingTestEventsUnion()}
    ),
    ranked_monthly_tests AS (
      SELECT
        org_id,
        patient_id,
        test_at,
        test_date,
        visit_id,
        appointment_type_id,
        ${attributedLocationSql('location_id')} AS location_id,
        YEAR(test_date) AS year,
        MONTH(test_date) AS month,
        ROW_NUMBER() OVER (
          PARTITION BY org_id, patient_id, YEAR(test_date), MONTH(test_date)
          ORDER BY test_at ASC, visit_id ASC
        ) AS rn
      FROM hearing_test_events
      WHERE test_date >= ?
        AND test_date < ?
    ),
    earliest_monthly_tests AS (
      SELECT
        org_id,
        patient_id,
        test_date,
        appointment_type_id,
        location_id,
        year,
        month
      FROM ranked_monthly_tests
      WHERE rn = 1
    ),
    cohort_opps AS (
      SELECT DISTINCT org_id, patient_id, year, month
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND test_date IS NOT NULL
        AND (${buildMonthFilterClause(monthsLength)})
    ),
    window_opps AS (
      SELECT
        emt.org_id,
        emt.patient_id,
        emt.test_date,
        emt.location_id
      FROM earliest_monthly_tests emt
      INNER JOIN cohort_opps co
        ON co.org_id = emt.org_id
        AND co.patient_id = emt.patient_id
        AND co.year = emt.year
        AND co.month = emt.month
      LEFT JOIN cdr_appointment_type apt
        ON apt.id = emt.appointment_type_id
        AND apt.org_id = emt.org_id
        AND apt.deactivated_at IS NULL
      WHERE (apt.quiver_appointment_type_key IS NULL
        OR apt.quiver_appointment_type_key NOT IN (?))
        ${locationClause}
    ),
    closed_opps AS (
      SELECT DISTINCT wo.org_id, wo.patient_id, wo.test_date
      FROM window_opps wo
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wo.org_id
        AND invoice.patient_id = wo.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wo.test_date
        AND invoice.issued_at < DATE_ADD(wo.test_date, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
  `
}

function opportunisticBinds(
  orgIds: number[],
  window: TrailingMonthWindow,
  months: ReturnType<typeof eachMonthInWindow>,
  locationIds: number[] | undefined,
): unknown[] {
  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const binds: unknown[] = [
    ...hearingTestEventsUnionParams(orgIds, hearingTestKeys),
    window.startDateInclusive,
    window.endDateExclusive,
    orgIds,
    ...monthParams,
    hearingTestKeys,
  ]
  if (locationIds != null) binds.push(locationIds)
  binds.push(NEW_PATIENT_TIME_ON_DAYS)
  return binds
}

export async function queryVcpPlannerOpportunisticTestingActuals(
  dataSource: DataSource,
  params: VcpPlannerOpportunisticTestingParams,
): Promise<VcpPlannerOpportunisticTestingActuals> {
  if (params.orgIds.length === 0) {
    return {
      opportunisticOppCountActual: null,
      opportunisticOppClosedCountActual: null,
    }
  }

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<OpportunisticCountRow[]>(
    `
    ${sqlOpportunisticTestingCtes(months.length, params.locationIds)}
    SELECT
      COUNT(*) AS opportunisticOppCount,
      COUNT(co.patient_id) AS opportunisticOppClosedCount
    FROM window_opps wo
    LEFT JOIN closed_opps co
      ON co.org_id = wo.org_id
      AND co.patient_id = wo.patient_id
      AND co.test_date = wo.test_date
    `,
    opportunisticBinds(params.orgIds, params.window, months, params.locationIds),
  )

  const row = rows[0]
  return {
    opportunisticOppCountActual: parseCount(row?.opportunisticOppCount),
    opportunisticOppClosedCountActual: parseCount(row?.opportunisticOppClosedCount),
  }
}

/** Per-location opportunistic-testing counts for snapshot gather. */
export async function queryOpportunisticTestingCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerOpportunisticTestingLocationCount[]> {
  if (params.orgIds.length === 0) return []

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<OpportunisticLocationRow[]>(
    `
    ${sqlOpportunisticTestingCtes(months.length)}
    SELECT
      wo.location_id AS locationId,
      COUNT(*) AS opportunisticCount,
      COUNT(co.patient_id) AS opportunisticClosedCount
    FROM window_opps wo
    LEFT JOIN closed_opps co
      ON co.org_id = wo.org_id
      AND co.patient_id = wo.patient_id
      AND co.test_date = wo.test_date
    GROUP BY wo.location_id
    `,
    opportunisticBinds(params.orgIds, params.window, months, undefined),
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    opportunisticCount: parseCount(row.opportunisticCount),
    opportunisticClosedCount: parseCount(row.opportunisticClosedCount),
  }))
}
