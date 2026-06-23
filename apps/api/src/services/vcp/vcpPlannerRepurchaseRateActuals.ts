import type { DataSource } from 'typeorm'
import { ensureOrgCohortMonths } from './vcpPlannerPatientCohortFacts'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'
import { NEW_PATIENT_TIME_ON_DAYS } from './vcpVisitDuration'

export type VcpPlannerRepurchaseRateParams = {
  orgIds: number[]
  window: TrailingMonthWindow
}

export type VcpPlannerRepurchaseRateActuals = {
  repurchaseRateActual: number | null
}

type RepurchaseRateRow = {
  repurchaseOppCount: string | number | null
  repurchasedCount: string | number | null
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

export async function queryVcpPlannerRepurchaseRateActuals(
  dataSource: DataSource,
  params: VcpPlannerRepurchaseRateParams,
): Promise<VcpPlannerRepurchaseRateActuals> {
  if (params.orgIds.length === 0) {
    return { repurchaseRateActual: null }
  }

  for (const orgId of params.orgIds) {
    await ensureOrgCohortMonths(dataSource, orgId, params.window)
  }

  const months = eachMonthInWindow(params.window)
  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])

  const rows = await dataSource.query<RepurchaseRateRow[]>(
    `
    WITH window_repurchase_opps AS (
      SELECT org_id, patient_id, test_at
      FROM rpt_org_monthly_cohort_member
      WHERE org_id IN (?)
        AND cohort_type = 'repurchase'
        AND test_at IS NOT NULL
        AND (${buildMonthFilterClause(months.length)})
    ),
    repurchased_opps AS (
      SELECT DISTINCT wro.org_id, wro.patient_id, wro.test_at
      FROM window_repurchase_opps wro
      INNER JOIN cdr_invoice invoice ON invoice.org_id = wro.org_id
        AND invoice.patient_id = wro.patient_id
        AND invoice.deactivated_at IS NULL
        AND invoice.issued_at IS NOT NULL
        AND invoice.issued_at >= wro.test_at
        AND invoice.issued_at < DATE_ADD(wro.test_at, INTERVAL ? DAY)
        AND (invoice.status IS NULL OR invoice.status NOT IN ('draft', 'canceled'))
      INNER JOIN cdr_line_item line ON line.invoice_id = invoice.id
        AND line.org_id = invoice.org_id
        AND line.deactivated_at IS NULL
        AND line.type_code = 'HAID'
    )
    SELECT
      COUNT(*) AS repurchaseOppCount,
      COUNT(ro.patient_id) AS repurchasedCount
    FROM window_repurchase_opps wro
    LEFT JOIN repurchased_opps ro
      ON ro.org_id = wro.org_id
      AND ro.patient_id = wro.patient_id
      AND ro.test_at = wro.test_at
    `,
    [params.orgIds, ...monthParams, NEW_PATIENT_TIME_ON_DAYS],
  )

  const row = rows[0]
  return {
    repurchaseRateActual: parseRepurchaseRatePercent(
      row?.repurchasedCount,
      row?.repurchaseOppCount,
    ),
  }
}
