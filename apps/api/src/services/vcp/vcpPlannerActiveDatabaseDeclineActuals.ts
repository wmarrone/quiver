import type { DataSource } from 'typeorm'
import type { VcpActiveDatabaseDeclineMonthlySnapshot } from '@quiver/types'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  ACTIVE_DATABASE_VISIT_STATUSES,
  queryActiveDatabaseLocationMonthSeries,
  type VcpPlannerActiveDatabaseParams,
} from './vcpPlannerActiveDatabaseActuals'
import {
  activeDatabaseLookbackRange,
  eachMonthInWindow,
  isoDateUtc,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
  type UtcMonth,
} from './vcpTrailingWindow'

export type VcpPlannerActiveDatabaseDeclineActuals = {
  activeDatabaseDeclineRateActual: number | null
  activeDatabaseDeclineMonthlySeries: VcpActiveDatabaseDeclineMonthlySnapshot[]
}

export type DeclineLocationMonthCount = {
  year: number
  month: number
  locationId: number
  fellOutCount: number
  priorActiveCount: number
}

export function priorUtcMonth(year: number, month: number): UtcMonth {
  if (month === 0) {
    return { year: year - 1, month: 11 }
  }
  return { year, month: month - 1 }
}

export function nextUtcMonth(year: number, month: number): UtcMonth {
  if (month === 11) {
    return { year: year + 1, month: 0 }
  }
  return { year, month: month + 1 }
}

export function computeDeclineRatePercent(
  fellOutCount: number,
  priorActiveCount: number,
): number | null {
  if (priorActiveCount === 0) {
    return null
  }
  return Math.round((fellOutCount / priorActiveCount) * 1000) / 10
}

/** Pooled monthly decline: Σ fell out ÷ Σ prior active, rounded to 0.1 percent. */
export function pooledDeclineRatePercent(
  series: readonly Pick<
    VcpActiveDatabaseDeclineMonthlySnapshot,
    'fellOutCount' | 'priorActiveCount'
  >[],
): number | null {
  const fellOut = series.reduce((total, point) => total + point.fellOutCount, 0)
  const prior = series.reduce((total, point) => total + point.priorActiveCount, 0)
  return computeDeclineRatePercent(fellOut, prior)
}

function buildTransitionsUnionSql(months: readonly UtcMonth[]): {
  sql: string
  binds: unknown[]
} {
  const parts: string[] = []
  const binds: unknown[] = []
  for (const { year, month } of months) {
    const prior = priorUtcMonth(year, month)
    const priorRange = activeDatabaseLookbackRange(prior.year, prior.month)
    const currentRange = activeDatabaseLookbackRange(year, month)
    parts.push(
      'SELECT ? AS year, ? AS month, CAST(? AS DATE) AS prior_lookback_start, ' +
        'CAST(? AS DATE) AS prior_lookback_end_exclusive, ' +
        'CAST(? AS DATE) AS current_lookback_start, CAST(? AS DATE) AS current_lookback_end_exclusive',
    )
    binds.push(
      year,
      month,
      priorRange.lookbackStart,
      priorRange.lookbackEndExclusive,
      currentRange.lookbackStart,
      currentRange.lookbackEndExclusive,
    )
  }
  return { sql: parts.join(' UNION ALL '), binds }
}

/**
 * Set-based fell-out + prior-active counts for every month transition in the window,
 * grouped by prior-window last-seen location. One query for fell-out; prior-active
 * is derived from the set-based active-DB location series of the prior month.
 */
export async function queryDeclineLocationMonthSeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<DeclineLocationMonthCount[]> {
  const months = eachMonthInWindow(params.window)
  if (params.orgIds.length === 0 || months.length === 0) {
    return []
  }

  const { sql: transitionsSql, binds: transitionBinds } = buildTransitionsUnionSql(months)
  // Must reference the outer FROM alias (`pa`); `prior_ranked` is a CTE that is
  // not in scope in the outer WHERE.
  const locationFilter = params.locationIds != null ? 'AND pa.location_id IN (?)' : ''
  const statuses = [...ACTIVE_DATABASE_VISIT_STATUSES]
  const binds: unknown[] = [...transitionBinds, params.orgIds, params.orgIds, statuses]
  if (params.locationIds != null) {
    binds.push(params.locationIds)
  }

  const fellOutRows = await dataSource.query<
    Array<{
      year: string | number
      month: string | number
      locationId: string | number
      fellOutCount: string | number
    }>
  >(
    `
    WITH transitions AS (
      ${transitionsSql}
    ),
    prior_ranked AS (
      SELECT
        t.year AS year,
        t.month AS month,
        visit.patient_id AS patient_id,
        ${attributedLocationSql('visit.location_id')} AS location_id,
        ROW_NUMBER() OVER (
          PARTITION BY t.year, t.month, visit.patient_id
          ORDER BY visit.visit_anchor_at DESC, visit.id DESC
        ) AS rn
      FROM transitions t
      INNER JOIN cdr_visit visit
        ON visit.org_id IN (?)
        AND visit.deactivated_at IS NULL
        AND visit.status IN (${ACTIVE_DATABASE_VISIT_STATUSES.map((s) => `'${s}'`).join(', ')})
        AND visit.visit_anchor_date IS NOT NULL
        AND visit.visit_anchor_date >= t.prior_lookback_start
        AND visit.visit_anchor_date < t.prior_lookback_end_exclusive
    ),
    prior_active AS (
      SELECT year, month, patient_id, location_id
      FROM prior_ranked
      WHERE rn = 1
    )
    SELECT
      pa.year AS year,
      pa.month AS month,
      pa.location_id AS locationId,
      COUNT(*) AS fellOutCount
    FROM prior_active pa
    INNER JOIN transitions t ON t.year = pa.year AND t.month = pa.month
    WHERE NOT EXISTS (
      SELECT 1 FROM cdr_visit current_visit
      WHERE current_visit.org_id IN (?)
        AND current_visit.patient_id = pa.patient_id
        AND current_visit.deactivated_at IS NULL
        AND current_visit.status IN (?)
        AND current_visit.visit_anchor_date IS NOT NULL
        AND current_visit.visit_anchor_date >= t.current_lookback_start
        AND current_visit.visit_anchor_date < t.current_lookback_end_exclusive
    )
      ${locationFilter}
    GROUP BY pa.year, pa.month, pa.location_id
    `,
    binds,
  )

  // Prior-active per location in one set-based pass: the prior months of a
  // contiguous window are themselves contiguous, so compute the active-DB
  // location series over that shifted window and map each prior month onto the
  // transition month that follows it.
  const priorMonths = months.map(({ year, month }) => priorUtcMonth(year, month))
  const firstPrior = priorMonths[0]!
  const lastPrior = priorMonths[priorMonths.length - 1]!
  const priorStart = new Date(Date.UTC(firstPrior.year, firstPrior.month, 1, 0, 0, 0, 0))
  const priorEndExclusive = new Date(Date.UTC(lastPrior.year, lastPrior.month + 1, 1, 0, 0, 0, 0))
  const priorWindow: TrailingMonthWindow = {
    startInclusive: priorStart,
    endInclusive: new Date(Date.UTC(lastPrior.year, lastPrior.month + 1, 0, 23, 59, 59, 999)),
    endExclusive: priorEndExclusive,
    startDateInclusive: isoDateUtc(priorStart),
    endDateExclusive: isoDateUtc(priorEndExclusive),
    periodStart: '',
    periodEnd: '',
    salesThroughDateExclusive: params.window.salesThroughDateExclusive,
  }
  const priorActiveRows = await queryActiveDatabaseLocationMonthSeries(dataSource, {
    orgIds: params.orgIds,
    window: priorWindow,
    locationIds: params.locationIds,
  })

  const priorActiveByKey = new Map<string, number>()
  for (const row of priorActiveRows) {
    const transition = nextUtcMonth(row.year, row.month)
    priorActiveByKey.set(`${transition.year}-${transition.month}:${row.locationId}`, row.count)
  }

  const resultKeys = new Set<string>()
  const results: DeclineLocationMonthCount[] = []

  for (const row of fellOutRows) {
    const year = Number(row.year)
    const month = Number(row.month)
    const locationId = Number(row.locationId) || UNATTRIBUTED_LOCATION_ID
    const key = `${year}-${month}:${locationId}`
    resultKeys.add(key)
    results.push({
      year,
      month,
      locationId,
      fellOutCount: parseInt(String(row.fellOutCount), 10) || 0,
      priorActiveCount: priorActiveByKey.get(key) ?? 0,
    })
  }

  // Include location months that had prior active patients but zero fell-out.
  for (const [key, priorActiveCount] of priorActiveByKey) {
    if (resultKeys.has(key) || priorActiveCount <= 0) continue
    const [ym, loc] = key.split(':')
    const [yearStr, monthStr] = ym!.split('-')
    results.push({
      year: Number(yearStr),
      month: Number(monthStr),
      locationId: Number(loc) || UNATTRIBUTED_LOCATION_ID,
      fellOutCount: 0,
      priorActiveCount,
    })
  }

  return results
}

export async function queryActiveDatabaseDeclineMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpActiveDatabaseDeclineMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  if (months.length === 0) {
    return []
  }

  const locationRows = await queryDeclineLocationMonthSeries(dataSource, params)
  const byMonth = new Map<string, { fellOutCount: number; priorActiveCount: number }>()
  for (const row of locationRows) {
    const key = `${row.year}-${row.month}`
    const existing = byMonth.get(key) ?? { fellOutCount: 0, priorActiveCount: 0 }
    existing.fellOutCount += row.fellOutCount
    existing.priorActiveCount += row.priorActiveCount
    byMonth.set(key, existing)
  }

  return months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    const totals = byMonth.get(`${year}-${month}`) ?? { fellOutCount: 0, priorActiveCount: 0 }
    return {
      periodStart,
      periodEnd,
      fellOutCount: totals.fellOutCount,
      priorActiveCount: totals.priorActiveCount,
      declineRatePercent: computeDeclineRatePercent(totals.fellOutCount, totals.priorActiveCount),
    }
  })
}

export async function queryVcpPlannerActiveDatabaseDeclineActuals(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpPlannerActiveDatabaseDeclineActuals> {
  const activeDatabaseDeclineMonthlySeries = await queryActiveDatabaseDeclineMonthlySeries(
    dataSource,
    params,
  )

  return {
    activeDatabaseDeclineMonthlySeries,
    activeDatabaseDeclineRateActual: pooledDeclineRatePercent(activeDatabaseDeclineMonthlySeries),
  }
}
