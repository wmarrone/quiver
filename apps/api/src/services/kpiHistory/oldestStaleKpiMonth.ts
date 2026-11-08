import { DEFINITION_VERSION } from '@quiver/definitions'
import type { DataSource } from 'typeorm'
import type { CalendarMonth } from '../rpt/rptProviderHoursService'
import { KPI_HISTORY_COMPUTATION_VERSION } from './kpiHistoryVersions'

/**
 * Oldest stored month whose computation or definition version is not the
 * current constant. A newer stored version is stale too. Null when every
 * row matches.
 */
export async function oldestStaleKpiMonth(
  dataSource: DataSource,
  orgId: number,
  versions: { computation: number; definition: number } = {
    computation: KPI_HISTORY_COMPUTATION_VERSION,
    definition: DEFINITION_VERSION,
  },
): Promise<CalendarMonth | null> {
  const rows = await dataSource.query<Array<{ year: number; month: number }>>(
    `SELECT year, month
     FROM rpt_org_location_monthly_kpi_snapshot
     WHERE org_id = ?
       AND (computation_version <> ? OR definition_version <> ?)
     ORDER BY year ASC, month ASC
     LIMIT 1`,
    [orgId, versions.computation, versions.definition],
  )
  const row = rows[0]
  const year = Number(row?.year)
  const month = Number(row?.month)
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null
  return { year, month }
}
