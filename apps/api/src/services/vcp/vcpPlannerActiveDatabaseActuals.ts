import type { DataSource } from 'typeorm'
import type { VcpActiveDatabaseMonthlySnapshot } from '@quiver/types'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  activeDatabaseLookbackRange,
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
  type UtcMonth,
} from './vcpTrailingWindow'

export const ACTIVE_DATABASE_VISIT_STATUSES = ['completed', 'arrived', 'ready'] as const

const STATUS_SQL = ACTIVE_DATABASE_VISIT_STATUSES.map((s) => `'${s}'`).join(', ')

export type VcpPlannerActiveDatabaseParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerActiveDatabaseActuals = {
  activeDatabaseCountActual: number
  activeDatabaseMonthlySeries: VcpActiveDatabaseMonthlySnapshot[]
}

/** Per-location counts for one snapshot month (0-based month). */
export type ActiveDatabaseLocationMonthCount = {
  year: number
  month: number
  locationId: number
  count: number
}

function buildSnapshotsUnionSql(months: readonly UtcMonth[]): {
  sql: string
  binds: unknown[]
} {
  const parts: string[] = []
  const binds: unknown[] = []
  for (const { year, month } of months) {
    const { lookbackStart, lookbackEndExclusive } = activeDatabaseLookbackRange(year, month)
    parts.push(
      'SELECT ? AS year, ? AS month, CAST(? AS DATE) AS lookback_start, CAST(? AS DATE) AS lookback_end_exclusive',
    )
    binds.push(year, month, lookbackStart, lookbackEndExclusive)
  }
  return { sql: parts.join(' UNION ALL '), binds }
}

/**
 * Set-based active-database counts for every snapshot month in the window,
 * grouped by last-seen location. One query replaces N per-month round trips.
 */
export async function queryActiveDatabaseLocationMonthSeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<ActiveDatabaseLocationMonthCount[]> {
  const months = eachMonthInWindow(params.window)
  if (params.orgIds.length === 0 || months.length === 0) {
    return []
  }

  const { sql: snapshotsSql, binds: snapshotBinds } = buildSnapshotsUnionSql(months)
  const locationFilter = params.locationIds != null ? 'AND ranked.location_id IN (?)' : ''
  const binds: unknown[] = [...snapshotBinds, params.orgIds]
  if (params.locationIds != null) {
    binds.push(params.locationIds)
  }

  const rows = await dataSource.query<
    Array<{
      year: string | number
      month: string | number
      locationId: string | number
      count: string | number
    }>
  >(
    `
    WITH snapshots AS (
      ${snapshotsSql}
    ),
    ranked AS (
      SELECT
        s.year AS year,
        s.month AS month,
        visit.patient_id AS patient_id,
        ${attributedLocationSql('visit.location_id')} AS location_id,
        ROW_NUMBER() OVER (
          PARTITION BY s.year, s.month, visit.patient_id
          ORDER BY visit.visit_anchor_at DESC, visit.id DESC
        ) AS rn
      FROM snapshots s
      INNER JOIN cdr_visit visit
        ON visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (${STATUS_SQL})
        AND visit.visit_anchor_date IS NOT NULL
        AND visit.visit_anchor_date >= s.lookback_start
        AND visit.visit_anchor_date < s.lookback_end_exclusive
    )
    SELECT year, month, location_id AS locationId, COUNT(*) AS count
    FROM ranked
    WHERE rn = 1
      ${locationFilter}
    GROUP BY year, month, location_id
    `,
    binds,
  )

  return rows.map((row) => ({
    year: Number(row.year),
    month: Number(row.month),
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    count: parseInt(String(row.count), 10) || 0,
  }))
}

/**
 * Distinct patients for one practice and one snapshot month.
 * `month` is 0-based, matching `activeDatabaseLookbackRange`.
 * Deactivated locations and unattributed visits are included.
 */
export async function queryActiveDatabasePracticeDistinct(
  dataSource: DataSource,
  params: { orgId: number; year: number; month: number },
): Promise<number> {
  const { sql: snapshotsSql, binds: snapshotBinds } = buildSnapshotsUnionSql([
    { year: params.year, month: params.month },
  ])
  const rows = await dataSource.query<Array<{ count: string | number }>>(
    `
    WITH snapshots AS (
      ${snapshotsSql}
    ),
    ranked AS (
      SELECT visit.patient_id AS patient_id
      FROM snapshots s
      INNER JOIN cdr_visit visit
        ON visit.org_id = ?
        AND visit.deactivated_at IS NULL
        AND visit.status IN (${STATUS_SQL})
        AND visit.visit_anchor_date IS NOT NULL
        AND visit.visit_anchor_date >= s.lookback_start
        AND visit.visit_anchor_date < s.lookback_end_exclusive
    )
    SELECT COUNT(DISTINCT patient_id) AS count
    FROM ranked
    `,
    [...snapshotBinds, params.orgId],
  )
  return parseInt(String(rows[0]?.count ?? 0), 10) || 0
}

export async function queryActiveDatabaseMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpActiveDatabaseMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  if (months.length === 0) {
    return []
  }

  const locationRows = await queryActiveDatabaseLocationMonthSeries(dataSource, params)
  const totals = new Map<string, number>()
  for (const row of locationRows) {
    const key = `${row.year}-${row.month}`
    totals.set(key, (totals.get(key) ?? 0) + row.count)
  }

  return months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return {
      periodStart,
      periodEnd,
      count: totals.get(`${year}-${month}`) ?? 0,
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
