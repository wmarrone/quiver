import type { DataSource } from 'typeorm'
import { ensureOrgCohortMonths } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import { TNS_SALE_FOLLOW_UP_MONTHS } from './vcpVisitDuration'

export type VcpPlannerTnsParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerTnsActuals = {
  patientTestedNotSoldCountActual: number | null
}

export type VcpPlannerTnsLocationCount = {
  locationId: number
  tnsCount: number
}

type TnsCountRow = {
  tnsCount: string | number | null
}

type TnsLocationRow = {
  locationId: number | string
  tnsCount: string | number | null
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function parseTnsCount(value: string | number | null | undefined): number {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

function windowOppsCte(monthsLength: number, locationIds?: number[]): string {
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  return `
    WITH window_opps AS (
      SELECT org_id, patient_id, test_date, location_id
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND test_date IS NOT NULL
        AND (${buildMonthFilterClause(monthsLength)})
        ${locationClause}
    ),
    sold_opps AS (
      SELECT DISTINCT wo.org_id, wo.patient_id, wo.test_date
      FROM window_opps wo
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wo.org_id
        AND invoice.patient_id = wo.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wo.test_date
        AND invoice.issued_at < DATE_ADD(wo.test_date, INTERVAL ? MONTH)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
  `
}

function tnsBinds(
  orgIds: number[],
  months: ReturnType<typeof eachMonthInWindow>,
  locationIds: number[] | undefined,
): unknown[] {
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const binds: unknown[] = [orgIds, ...monthParams]
  if (locationIds != null) binds.push(locationIds)
  binds.push(TNS_SALE_FOLLOW_UP_MONTHS)
  return binds
}

export async function queryVcpPlannerTnsActuals(
  dataSource: DataSource,
  params: VcpPlannerTnsParams,
): Promise<VcpPlannerTnsActuals> {
  if (params.orgIds.length === 0) {
    return { patientTestedNotSoldCountActual: null }
  }

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const rows = await dataSource.query<TnsCountRow[]>(
    `
    ${windowOppsCte(months.length, params.locationIds)}
    SELECT COUNT(*) AS tnsCount
    FROM window_opps wo
    LEFT JOIN sold_opps so
      ON so.org_id = wo.org_id
      AND so.patient_id = wo.patient_id
      AND so.test_date = wo.test_date
    WHERE so.patient_id IS NULL
    `,
    tnsBinds(params.orgIds, months, params.locationIds),
  )

  const row = rows[0]
  return {
    patientTestedNotSoldCountActual: parseTnsCount(row?.tnsCount),
  }
}

/** Per-location TNS counts for snapshot gather (practice = sum of locations). */
export async function queryTnsCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<VcpPlannerTnsLocationCount[]> {
  if (params.orgIds.length === 0) return []

  await ensureOrgCohortMonths(dataSource, params.orgIds, params.window)

  const months = eachMonthInWindow(params.window)
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const rows = await dataSource.query<TnsLocationRow[]>(
    `
    ${windowOppsCte(months.length)}
    SELECT wo.location_id AS locationId, COUNT(*) AS tnsCount
    FROM window_opps wo
    LEFT JOIN sold_opps so
      ON so.org_id = wo.org_id
      AND so.patient_id = wo.patient_id
      AND so.test_date = wo.test_date
    WHERE so.patient_id IS NULL
    GROUP BY wo.location_id
    `,
    [params.orgIds, ...monthParams, TNS_SALE_FOLLOW_UP_MONTHS],
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || 0,
    tnsCount: parseTnsCount(row.tnsCount),
  }))
}
