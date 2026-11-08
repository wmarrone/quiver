import type { DataSource } from 'typeorm'
import { attributedLocationSql } from '../vcp/vcpAttributedLocation'
import { ACTIVE_DATABASE_VISIT_STATUSES } from '../vcp/vcpPlannerActiveDatabaseActuals'
import { activeDatabaseLookbackRange } from '../vcp/vcpTrailingWindow'

const STATUS_SQL = ACTIVE_DATABASE_VISIT_STATUSES.map((status) => `'${status}'`).join(', ')

/**
 * Distinct patients at each location for one snapshot month.
 * `month` is 0-based, the same argument the practice distinct query takes.
 * A patient seen at two locations counts at each. The practice total uses a separate query.
 */
export async function queryActiveDatabaseCountsByLocation(
  dataSource: DataSource,
  params: { orgId: number; year: number; month: number },
): Promise<Map<number, number>> {
  const range = activeDatabaseLookbackRange(params.year, params.month)
  const rows = await dataSource.query<Array<{ locationId: unknown; count: unknown }>>(
    `SELECT ${attributedLocationSql('visit.location_id')} AS locationId,
            COUNT(DISTINCT visit.patient_id) AS count
       FROM cdr_visit visit
      WHERE visit.org_id = ?
        AND visit.deactivated_at IS NULL
        AND visit.status IN (${STATUS_SQL})
        AND visit.visit_anchor_date IS NOT NULL
        AND visit.visit_anchor_date >= ?
        AND visit.visit_anchor_date < ?
      GROUP BY ${attributedLocationSql('visit.location_id')}`,
    [params.orgId, range.lookbackStart, range.lookbackEndExclusive],
  )
  const counts = new Map<number, number>()
  for (const row of rows) {
    const locationId = Number(row.locationId)
    const count = Number(row.count)
    if (!Number.isInteger(locationId) || !Number.isFinite(count)) continue
    counts.set(locationId, count)
  }
  return counts
}
