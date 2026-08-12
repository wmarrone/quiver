import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import type { TrailingMonthWindow } from './vcpTrailingWindow'

export const EXCLUDED_INVOICE_STATUSES = ['draft', 'canceled'] as const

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
    .andWhere(`${prefix}deactivatedAt IS NULL`)
    .andWhere(`${prefix}issuedAt IS NOT NULL`)
    .andWhere(`${prefix}issuedAt >= :start`, { start: startInclusive })
    .andWhere(`${prefix}issuedAt < :endExclusive`, { endExclusive })
    .andWhere(`(${prefix}status IS NULL OR ${prefix}status NOT IN (:...excludedStatuses))`, {
      excludedStatuses: [...EXCLUDED_INVOICE_STATUSES],
    })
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

export function applyPositiveInvoiceTotalFilter<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
  { invoiceAlias = 'invoice' }: Pick<VcpPlannerInvoiceWindowParams, 'invoiceAlias'> = {},
): SelectQueryBuilder<T> {
  const prefix = `${invoiceAlias}.`
  return qb.andWhere(`CAST(${prefix}totalAmountCents AS SIGNED) > 0`)
}
