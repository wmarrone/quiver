import type { DataSource } from 'typeorm'
import { ensureOrgCohortMonths } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import { TNS_SALE_FOLLOW_UP_MONTHS } from './vcpVisitDuration'

export type VcpPlannerTnsParams = {
  orgIds: number[]
  window: TrailingMonthWindow
}

export type VcpPlannerTnsActuals = {
  patientTestedNotSoldCountActual: number | null
}

type TnsCountRow = {
  tnsCount: string | number | null
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function parseTnsCount(value: string | number | null | undefined): number {
  const count = Number(value)
  return Number.isFinite(count) ? count : 0
}

export async function queryVcpPlannerTnsActuals(
  dataSource: DataSource,
  params: VcpPlannerTnsParams,
): Promise<VcpPlannerTnsActuals> {
  if (params.orgIds.length === 0) {
    return { patientTestedNotSoldCountActual: null }
  }

  for (const orgId of params.orgIds) {
    await ensureOrgCohortMonths(dataSource, orgId, params.window)
  }

  const months = eachMonthInWindow(params.window)
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])

  const rows = await dataSource.query<TnsCountRow[]>(
    `
    WITH window_opps AS (
      SELECT org_id, patient_id, test_at
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND test_at IS NOT NULL
        AND (${buildMonthFilterClause(months.length)})
    ),
    sold_opps AS (
      SELECT DISTINCT wo.org_id, wo.patient_id, wo.test_at
      FROM window_opps wo
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wo.org_id
        AND invoice.patient_id = wo.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wo.test_at
        AND invoice.issued_at < DATE_ADD(wo.test_at, INTERVAL ? MONTH)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
    SELECT COUNT(*) AS tnsCount
    FROM window_opps wo
    LEFT JOIN sold_opps so
      ON so.org_id = wo.org_id
      AND so.patient_id = wo.patient_id
      AND so.test_at = wo.test_at
    WHERE so.patient_id IS NULL
    `,
    [params.orgIds, ...monthParams, TNS_SALE_FOLLOW_UP_MONTHS],
  )

  const row = rows[0]
  return {
    patientTestedNotSoldCountActual: parseTnsCount(row?.tnsCount),
  }
}
