import type { DataSource } from 'typeorm'
import { ensureOrgCohortMonths } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import { NEW_PATIENT_TIME_ON_DAYS } from './vcpVisitDuration'

export type VcpPlannerRepurchaseRateParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerRepurchaseRateActuals = {
  repurchaseRateActual: number | null
}

export type VcpPlannerRepurchaseRateCounts = {
  /** Repurchase-cohort opportunities in the window (denominator). */
  repurchaseOppCount: number
  /** Repurchase opps with a qualifying HAID close within 90 days (numerator). */
  repurchasedCount: number
}

export type VcpPlannerRepurchaseRateLocationCounts = VcpPlannerRepurchaseRateCounts & {
  locationId: number
}

type RepurchaseRateRow = {
  repurchaseOppCount: string | number | null
  repurchasedCount: string | number | null
}

type RepurchaseRateLocationRow = RepurchaseRateRow & {
  locationId: number | string
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function parseRepurchaseRatePercent(
  repurchasedCount: string | number | null | undefined,
  repurchaseOppCount: string | number | null | undefined,
): number | null {
  const denominator = Number(repurchaseOppCount)
  if (!Number.isFinite(denominator) || denominator === 0) {
    return null
  }
  const numerator = Number(repurchasedCount)
  if (!Number.isFinite(numerator)) {
    return null
  }
  return Math.round((numerator / denominator) * 10000) / 100
}

function repurchaseOppsCte(monthsLength: number, locationIds?: number[]): string {
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  return `
    WITH window_repurchase_opps AS (
      SELECT org_id, patient_id, test_date, location_id
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND cohort_type = 'repurchase'
        AND test_date IS NOT NULL
        AND (${buildMonthFilterClause(monthsLength)})
        ${locationClause}
    ),
    repurchased_opps AS (
      SELECT DISTINCT wro.org_id, wro.patient_id, wro.test_date
      FROM window_repurchase_opps wro
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wro.org_id
        AND invoice.patient_id = wro.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wro.test_date
        AND invoice.issued_at < DATE_ADD(wro.test_date, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
  `
}

function repurchaseBinds(
  orgIds: number[],
  months: ReturnType<typeof eachMonthInWindow>,
  locationIds: number[] | undefined,
): unknown[] {
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const binds: unknown[] = [orgIds, ...monthParams]
  if (locationIds != null) binds.push(locationIds)
  binds.push(NEW_PATIENT_TIME_ON_DAYS)
  return binds
}

/**
 * Raw repurchase-rate numerator/denominator for the window.
 * Attribute each opp to the cohort member's location_id.
 */
export async function queryRepurchaseRateCounts(
  dataSource: DataSource,
  params: VcpPlannerRepurchaseRateParams,
): Promise<VcpPlannerRepurchaseRateCounts> {
  if (params.orgIds.length === 0) {
    return { repurchaseOppCount: 0, repurchasedCount: 0 }
  }

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<RepurchaseRateRow[]>(
    `
    ${repurchaseOppsCte(months.length, params.locationIds)}
    SELECT
      COUNT(*) AS repurchaseOppCount,
      COUNT(ro.patient_id) AS repurchasedCount
    FROM window_repurchase_opps wro
    LEFT JOIN repurchased_opps ro
      ON ro.org_id = wro.org_id
      AND ro.patient_id = wro.patient_id
      AND ro.test_date = wro.test_date
    `,
    repurchaseBinds(params.orgIds, months, params.locationIds),
  )

  const row = rows[0]
  return {
    repurchaseOppCount: Math.round(Number(row?.repurchaseOppCount ?? 0)) || 0,
    repurchasedCount: Math.round(Number(row?.repurchasedCount ?? 0)) || 0,
  }
}

/** Per-location repurchase-rate counts for snapshot gather. */
export async function queryRepurchaseRateCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerRepurchaseRateLocationCounts[]> {
  if (params.orgIds.length === 0) return []

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const rows = await dataSource.query<RepurchaseRateLocationRow[]>(
    `
    ${repurchaseOppsCte(months.length)}
    SELECT
      wro.location_id AS locationId,
      COUNT(*) AS repurchaseOppCount,
      COUNT(ro.patient_id) AS repurchasedCount
    FROM window_repurchase_opps wro
    LEFT JOIN repurchased_opps ro
      ON ro.org_id = wro.org_id
      AND ro.patient_id = wro.patient_id
      AND ro.test_date = wro.test_date
    GROUP BY wro.location_id
    `,
    [params.orgIds, ...monthParams, NEW_PATIENT_TIME_ON_DAYS],
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    repurchaseOppCount: Math.round(Number(row.repurchaseOppCount ?? 0)) || 0,
    repurchasedCount: Math.round(Number(row.repurchasedCount ?? 0)) || 0,
  }))
}

export async function queryVcpPlannerRepurchaseRateActuals(
  dataSource: DataSource,
  params: VcpPlannerRepurchaseRateParams,
): Promise<VcpPlannerRepurchaseRateActuals> {
  const counts = await queryRepurchaseRateCounts(dataSource, params)
  return {
    repurchaseRateActual: parseRepurchaseRatePercent(
      counts.repurchasedCount,
      counts.repurchaseOppCount,
    ),
  }
}
