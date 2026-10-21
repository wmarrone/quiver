import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import { activeLineSql, countableInvoiceSql } from '@quiver/definitions'
import type { TrailingMonthWindow } from './vcpTrailingWindow'

export type VcpPlannerInvoiceWindowParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  invoiceAlias?: string
  /** When set, callers that pool ByLocation rows filter to these locations. */
  locationIds?: number[]
}

export type VcpPlannerInvoiceRangeParams = {
  orgIds: number[]
  startInclusive: Date
  endExclusive: Date
  invoiceAlias?: string
}

export function applyVcpPlannerInvoiceRange<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  { orgIds, startInclusive, endExclusive, invoiceAlias = 'invoice' }: VcpPlannerInvoiceRangeParams,
): SelectQueryBuilder<T> {
  const prefix = `${invoiceAlias}.`
  return qb
    .andWhere(`${prefix}orgId IN (:...orgIds)`, { orgIds })
    .andWhere(countableInvoiceSql(invoiceAlias))
    .andWhere(`${prefix}issuedAt IS NOT NULL`)
    .andWhere(`${prefix}issuedAt >= :start`, { start: startInclusive })
    .andWhere(`${prefix}issuedAt < :endExclusive`, { endExclusive })
}

export function applyVcpPlannerInvoiceWindow<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  { orgIds, window, invoiceAlias = 'invoice' }: VcpPlannerInvoiceWindowParams,
): SelectQueryBuilder<T> {
  return applyVcpPlannerInvoiceRange(qb, {
    orgIds,
    startInclusive: window.startInclusive,
    endExclusive: window.endExclusive,
    invoiceAlias,
  })
}

/**
 * One invoice's revenue: the sum of its active line cents. Dashboard Invoiced adds the
 * same lines, so a deactivated line never counts here while the header total still holds it.
 */
export function invoiceActiveLineCentsSql(invoiceAlias = 'invoice'): string {
  return `(
    SELECT COALESCE(SUM(CAST(active_line.total_amount_cents AS SIGNED)), 0)
    FROM cdr_line_item active_line
    WHERE active_line.invoice_id = ${invoiceAlias}.id
      AND active_line.org_id = ${invoiceAlias}.org_id
      AND ${activeLineSql('active_line')}
  )`
}

export function applyPositiveInvoiceTotalFilter<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  { invoiceAlias = 'invoice' }: Pick<VcpPlannerInvoiceWindowParams, 'invoiceAlias'> = {},
): SelectQueryBuilder<T> {
  return qb.andWhere(`${invoiceActiveLineCentsSql(invoiceAlias)} > 0`)
}
