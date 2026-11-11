import { activeLineSql, countableInvoiceSql } from './sql.js'

const ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/

function sqlAlias(name: string): string {
  if (!ALIAS.test(name)) throw new Error(`Not a SQL alias: ${name}`)
  return name
}

/**
 * Live sale-attached adjustment: not deactivated, on a countable invoice in
 * the same org, and that invoice still has an active line. Draft and canceled
 * invoices are excluded by {@link countableInvoiceSql}. The adjustment's own
 * line does not have to be active.
 */
export function nettedAdjustmentSql(adjAlias = 'adj', invoiceAlias = 'invoice'): string {
  const adj = sqlAlias(adjAlias)
  const invoice = sqlAlias(invoiceAlias)
  return [
    `${adj}.deactivated_at IS NULL`,
    countableInvoiceSql(invoice),
    `${invoice}.org_id = ${adj}.org_id`,
    `EXISTS (
      SELECT 1 FROM cdr_line_item line
      WHERE line.invoice_id = ${invoice}.id
        AND line.org_id = ${invoice}.org_id
        AND ${activeLineSql('line')}
    )`,
  ].join(' AND ')
}

/** Role join. Unmapped and typeless rows stay in the result with a null role. */
export function adjustmentRoleJoinSql(adjAlias = 'adj', mapAlias = 'map'): string {
  const adj = sqlAlias(adjAlias)
  const map = sqlAlias(mapAlias)
  return `LEFT JOIN cdr_adjustment_type_mapping ${map}
    ON ${map}.org_id = ${adj}.org_id
    AND ${map}.adjustment_type = ${adj}.adjustment_type`
}

/** Stored role, or `other` for an unmapped, null, or blank type. */
export function adjustmentBucketSql(adjAlias = 'adj', mapAlias = 'map'): string {
  sqlAlias(adjAlias)
  const map = sqlAlias(mapAlias)
  return `CASE
    WHEN ${map}.role IN ('price_concession', 'write_off', 'negotiated_rate') THEN ${map}.role
    ELSE 'other'
  END`
}
