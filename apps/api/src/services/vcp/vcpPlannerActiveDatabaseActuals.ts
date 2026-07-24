import type { DataSource } from 'typeorm'
import type { VcpActiveDatabaseMonthlySnapshot } from '@quiver/types'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  activeDatabaseLookbackRange,
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

export const ACTIVE_DATABASE_VISIT_STATUSES = ['completed', 'arrived', 'ready'] as const

/**
 * Sargable rewrite of COALESCE(scheduled_at, started_at) in [start, endExclusive).
 * Prefer scheduled_at when present; otherwise started_at. Lets MySQL use
 * IX_cdr_visit_org_scheduled_active / IX_cdr_visit_org_started_active.
 */
export function visitAnchorInRangeSql(
  alias: string,
  startParam: string,
  endParam: string,
  /** When true, emit snake_case column names (raw SQL). */
  snakeCase = false,
): string {
  const scheduled = snakeCase ? `${alias}.scheduled_at` : `${alias}.scheduledAt`
  const started = snakeCase ? `${alias}.started_at` : `${alias}.startedAt`
  return `((${scheduled} >= :${startParam} AND ${scheduled} < :${endParam}) OR (${scheduled} IS NULL AND ${started} >= :${startParam} AND ${started} < :${endParam}))`
}

export function visitAnchorPresentSql(alias: string, snakeCase = false): string {
  const scheduled = snakeCase ? `${alias}.scheduled_at` : `${alias}.scheduledAt`
  const started = snakeCase ? `${alias}.started_at` : `${alias}.startedAt`
  return `(${scheduled} IS NOT NULL OR ${started} IS NOT NULL)`
}

const STATUS_SQL = ACTIVE_DATABASE_VISIT_STATUSES.map((s) => `'${s}'`).join(', ')

/** Sargable visit-anchor range for raw SQL (`?` placeholders, start then end, twice). */
export function visitAnchorInRangeRawSql(alias: string): string {
  return `((${alias}.scheduled_at >= ? AND ${alias}.scheduled_at < ?) OR (${alias}.scheduled_at IS NULL AND ${alias}.started_at >= ? AND ${alias}.started_at < ?))`
}

/**
 * Per-patient last-seen location within a lookback window.
 * Structured so callers can `GROUP BY location_id` for location-grain reads;
 * practice total is `COUNT(*)` / `COUNT(DISTINCT patient_id)` over this set.
 *
 * Bind order after the leading orgIds: lookbackStart, lookbackEndExclusive,
 * lookbackStart, lookbackEndExclusive (range predicate uses start/end twice).
 */
export function sqlActiveDatabaseLastSeenPatients(): string {
  return `
    SELECT patient_id, location_id
    FROM (
      SELECT
        visit.patient_id AS patient_id,
        ${attributedLocationSql('visit.location_id')} AS location_id,
        ROW_NUMBER() OVER (
          PARTITION BY visit.patient_id
          ORDER BY COALESCE(visit.scheduled_at, visit.started_at) DESC, visit.id DESC
        ) AS rn
      FROM cdr_visit visit
      WHERE visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (${STATUS_SQL})
        AND ${visitAnchorPresentSql('visit', true)}
        AND ${visitAnchorInRangeRawSql('visit')}
    ) ranked
    WHERE rn = 1
  `
}

function lastSeenBindParams(params: ActiveDatabaseSnapshotParams): unknown[] {
  return [
    params.orgIds,
    params.lookbackStart,
    params.lookbackEndExclusive,
    params.lookbackStart,
    params.lookbackEndExclusive,
  ]
}

export type ActiveDatabaseSnapshotParams = {
  orgIds: number[]
  lookbackStart: Date
  lookbackEndExclusive: Date
}

export type ActiveDatabaseMonthParams = {
  orgIds: number[]
  year: number
  month: number
}

export type VcpPlannerActiveDatabaseParams = {
  orgIds: number[]
  window: TrailingMonthWindow
}

export type VcpPlannerActiveDatabaseActuals = {
  activeDatabaseCountActual: number
  activeDatabaseMonthlySeries: VcpActiveDatabaseMonthlySnapshot[]
}

export type ActiveDatabaseLocationCount = {
  locationId: number
  count: number
}

/** Practice active-database count (= sum of per-location counts incl. unattributed). */
export async function queryActiveDatabaseCountForSnapshot(
  dataSource: DataSource,
  params: ActiveDatabaseSnapshotParams,
): Promise<number> {
  if (params.orgIds.length === 0) {
    return 0
  }

  const rows = await dataSource.query<Array<{ activeCount: string | number | null }>>(
    `
    SELECT COUNT(*) AS activeCount
    FROM (
      ${sqlActiveDatabaseLastSeenPatients()}
    ) last_seen
    `,
    lastSeenBindParams(params),
  )

  return parseInt(String(rows[0]?.activeCount ?? 0), 10) || 0
}

/** Location-grained active-database counts (incl. unattributed sentinel). */
export async function queryActiveDatabaseCountsByLocation(
  dataSource: DataSource,
  params: ActiveDatabaseSnapshotParams,
): Promise<ActiveDatabaseLocationCount[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const rows = await dataSource.query<
    Array<{ locationId: string | number; count: string | number }>
  >(
    `
    SELECT location_id AS locationId, COUNT(*) AS count
    FROM (
      ${sqlActiveDatabaseLastSeenPatients()}
    ) last_seen
    GROUP BY location_id
    `,
    lastSeenBindParams(params),
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    count: parseInt(String(row.count), 10) || 0,
  }))
}

export async function queryActiveDatabaseCountForMonth(
  dataSource: DataSource,
  params: ActiveDatabaseMonthParams,
): Promise<number> {
  const { lookbackStart, lookbackEndExclusive } = activeDatabaseLookbackRange(
    params.year,
    params.month,
  )
  return queryActiveDatabaseCountForSnapshot(dataSource, {
    orgIds: params.orgIds,
    lookbackStart,
    lookbackEndExclusive,
  })
}

export async function queryActiveDatabaseMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpActiveDatabaseMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  const counts = await Promise.all(
    months.map(({ year, month }) =>
      queryActiveDatabaseCountForMonth(dataSource, { orgIds: params.orgIds, year, month }),
    ),
  )

  return months.map(({ year, month }, index) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return {
      periodStart,
      periodEnd,
      count: counts[index] ?? 0,
    }
  })
}

export async function queryVcpPlannerActiveDatabaseActuals(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpPlannerActiveDatabaseActuals> {
  const activeDatabaseMonthlySeries = await queryActiveDatabaseMonthlySeries(dataSource, params)
  const activeDatabaseCountActual = activeDatabaseMonthlySeries.at(-1)?.count ?? 0

  return {
    activeDatabaseMonthlySeries,
    activeDatabaseCountActual,
  }
}
