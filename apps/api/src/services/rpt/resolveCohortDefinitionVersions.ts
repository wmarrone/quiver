import type { DataSource } from 'typeorm'
import { DEFINITION_VERSION } from '@quiver/definitions'

export type CohortDefinitionVersionPair = {
  oldVersion: number
  newVersion: number
}

type VersionRow = {
  n: string | number | null
  nulls: string | number | null
  minVersion: string | number | null
}

/**
 * The only builder of the cohort audit pair. `newVersion` is the deployed
 * constant. `oldVersion` is the stored definition version on the member rows
 * this run will rewrite: the shared version, the minimum when they differ,
 * or the deployed constant when there are no rows or every row is unstamped.
 */
export async function resolveCohortDefinitionVersions(
  dataSource: DataSource,
  orgId: number,
  from: string,
  to: string,
): Promise<CohortDefinitionVersionPair> {
  const newVersion = DEFINITION_VERSION
  const rows = await dataSource.query<VersionRow[]>(
    `
      SELECT COUNT(*) AS n,
             SUM(definition_version IS NULL) AS nulls,
             MIN(definition_version) AS minVersion
      FROM rpt_org_monthly_cohort_member
      WHERE org_id = ?
        AND (year > ? OR (year = ? AND month >= ?))
        AND (year < ? OR (year = ? AND month <= ?))
    `,
    [orgId, yearOf(from), yearOf(from), monthOf(from), yearOf(to), yearOf(to), monthOf(to)],
  )
  const row = rows[0]
  const n = Number(row?.n ?? 0)
  const nulls = Number(row?.nulls ?? 0)
  const minVersion = row?.minVersion == null ? null : Number(row.minVersion)
  if (n === 0 || nulls === n || minVersion == null || !Number.isFinite(minVersion)) {
    return { oldVersion: newVersion, newVersion }
  }
  return { oldVersion: minVersion, newVersion }
}

function yearOf(isoMonth: string): number {
  return Number(isoMonth.slice(0, 4))
}

function monthOf(isoMonth: string): number {
  return Number(isoMonth.slice(5, 7))
}
