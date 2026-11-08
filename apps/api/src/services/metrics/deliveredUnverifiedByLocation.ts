import { deliveredUnverifiedBranchSql } from '@quiver/definitions'
import type { DataSource } from 'typeorm'

/** Unverified delivered cents for one organization and month, by location. */
export async function queryDeliveredUnverifiedByLocation(
  dataSource: DataSource,
  input: { orgId: number; start: Date; end: Date; locationIds: readonly number[] },
): Promise<Array<{ locationId: string | number | null; cents: string | number | null }>> {
  if (input.locationIds.length === 0) return []
  return dataSource.query(
    `SELECT COALESCE(invoice.location_id, 0) AS locationId,
            COALESCE(SUM(CAST(line.total_amount_cents AS SIGNED)), 0) AS cents
       FROM cdr_line_item line
       INNER JOIN cdr_invoice invoice
         ON invoice.id = line.invoice_id
        AND invoice.org_id = line.org_id
      WHERE line.org_id = ?
        AND invoice.org_id = ?
        AND invoice.issued_at >= ?
        AND invoice.issued_at < ?
        AND ${deliveredUnverifiedBranchSql()}
        AND COALESCE(invoice.location_id, 0) IN (?)
      GROUP BY COALESCE(invoice.location_id, 0)`,
    [input.orgId, input.orgId, input.start, input.end, input.locationIds],
  )
}
