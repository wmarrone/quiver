import type { DataSource } from 'typeorm'

export type ActivityMonth = { year: number; month: number }

/**
 * First month with a visit, invoice, delivery, return, exchange, payment, adjustment, or hours row.
 * Every joined table is filtered by the same organization id.
 */
export async function queryEarliestActivityByLocation(
  dataSource: DataSource,
  orgId: number,
): Promise<Map<number, ActivityMonth>> {
  const rows = await dataSource.query<Array<{ locationId: unknown; ym: unknown }>>(
    `SELECT locationId, MIN(ym) AS ym FROM (
       SELECT COALESCE(location_id, 0) AS locationId, DATE_FORMAT(visit_anchor_date, '%Y-%m') AS ym
         FROM cdr_visit
        WHERE org_id = ? AND deactivated_at IS NULL AND visit_anchor_date IS NOT NULL
       UNION ALL
       SELECT COALESCE(location_id, 0), DATE_FORMAT(issued_at, '%Y-%m')
         FROM cdr_invoice
        WHERE org_id = ? AND deactivated_at IS NULL AND issued_at IS NOT NULL
       UNION ALL
       SELECT COALESCE(invoice.location_id, 0), DATE_FORMAT(line.delivered_at, '%Y-%m')
         FROM cdr_line_item line
         INNER JOIN cdr_invoice invoice
           ON invoice.id = line.invoice_id
          AND invoice.org_id = line.org_id
        WHERE line.org_id = ? AND invoice.org_id = ?
          AND line.deactivated_at IS NULL AND line.delivered_at IS NOT NULL
       UNION ALL
       SELECT COALESCE(invoice.location_id, 0), DATE_FORMAT(line.returned_at, '%Y-%m')
         FROM cdr_line_item line
         INNER JOIN cdr_invoice invoice
           ON invoice.id = line.invoice_id
          AND invoice.org_id = line.org_id
        WHERE line.org_id = ? AND invoice.org_id = ?
          AND line.deactivated_at IS NULL AND line.returned_at IS NOT NULL
       UNION ALL
       SELECT COALESCE(invoice.location_id, 0), DATE_FORMAT(line.exchanged_at, '%Y-%m')
         FROM cdr_line_item line
         INNER JOIN cdr_invoice invoice
           ON invoice.id = line.invoice_id
          AND invoice.org_id = line.org_id
        WHERE line.org_id = ? AND invoice.org_id = ?
          AND line.deactivated_at IS NULL AND line.exchanged_at IS NOT NULL
       UNION ALL
       SELECT COALESCE(location_id, 0), DATE_FORMAT(paid_at, '%Y-%m')
         FROM cdr_payment
        WHERE org_id = ? AND deactivated_at IS NULL AND paid_at IS NOT NULL
       UNION ALL
       SELECT COALESCE(location_id, 0), DATE_FORMAT(adjusted_at, '%Y-%m')
         FROM cdr_adjustment
        WHERE org_id = ? AND deactivated_at IS NULL AND adjusted_at IS NOT NULL
       UNION ALL
       SELECT location_id, CONCAT(year, '-', LPAD(month, 2, '0'))
         FROM rpt_location_monthly_hours
        WHERE org_id = ?
     ) activity
     WHERE ym IS NOT NULL
     GROUP BY locationId`,
    [orgId, orgId, orgId, orgId, orgId, orgId, orgId, orgId, orgId, orgId, orgId],
  )
  const out = new Map<number, ActivityMonth>()
  for (const row of rows) {
    const month = monthFromYm(row.ym)
    const locationId = Number(row.locationId)
    if (month == null || !Number.isInteger(locationId)) continue
    out.set(locationId, month)
  }
  return out
}

function monthFromYm(value: unknown): ActivityMonth | null {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (match == null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null
  return { year, month }
}
