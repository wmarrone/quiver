import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm'
import {
  activeLineSql,
  countableInvoiceSql,
  deliveredDateSql,
  deliveredDeviceBranchSql,
  deliveredInWindowSql,
  deliveredServiceBranchSql,
  deliveredUnverifiedBranchSql,
  netLineCentsSql,
  returnDollarsCentsSql,
  returnedDateSql,
  returnedInWindowSql,
  unitEligibleHaidLineSql,
} from '@quiver/definitions'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { CdrVisit } from '../../entities/CdrVisit'
import type { FinancialCatalog } from '../financial/financialCatalog'
import { locationInstantWindowOr } from '../financial/financialLocationPredicates'
import { attributedLocationSql } from '../vcp/vcpAttributedLocation'

/** TypeORM rewrites these property names. The visit row must be the same org. */
/**
 * A deactivated visit matches neither this join nor the no-visit branch, so
 * its line is not delivered. Accepted tradeoff until a counter is stored.
 */
export const DELIVERED_VISIT_JOIN =
  'visit.id = invoice.visitId AND visit.orgId = invoice.orgId AND visit.deactivatedAt IS NULL'

export const DELIVERED_INVOICE_JOIN = 'invoice.id = line.invoiceId AND invoice.orgId = line.orgId'

export function passesDeliverySql(): string {
  return `(${deliveredDeviceBranchSql()} OR ${deliveredServiceBranchSql()} OR ${deliveredUnverifiedBranchSql()})`
}

export function deliveredLineQuery<T extends ObjectLiteral>(
  qb: SelectQueryBuilder<T>,
): SelectQueryBuilder<T> {
  return qb
    .innerJoin(CdrInvoice, 'invoice', DELIVERED_INVOICE_JOIN)
    .leftJoin(CdrVisit, 'visit', DELIVERED_VISIT_JOIN)
    .andWhere(activeLineSql('line'))
    .andWhere(countableInvoiceSql('invoice'))
}

export function lineItemQuery(dataSource: DataSource): SelectQueryBuilder<CdrLineItem> {
  return deliveredLineQuery(dataSource.getRepository(CdrLineItem).createQueryBuilder('line'))
}

type WindowParts = { sql: string; params: Record<string, Date | number> }

function mergeWindows(parts: WindowParts[]): WindowParts {
  return {
    sql: parts.map((part) => part.sql).join(' AND '),
    params: Object.assign({}, ...parts.map((part) => part.params)),
  }
}

/** Per-location civil windows on bare delivery columns. */
export function deliveryWindows(
  locSql: string,
  catalog: FinancialCatalog,
  prefix: string,
): { whereSql: string; params: Record<string, Date | number> } {
  const device = locationInstantWindowOr(
    locSql,
    'line.delivered_at',
    catalog,
    `${prefix}Dev`,
    'civilThroughAsOf',
  )
  const service = locationInstantWindowOr(
    locSql,
    'visit.visit_anchor_date',
    catalog,
    `${prefix}Svc`,
    'civilThroughAsOf',
  )
  const fallback = locationInstantWindowOr(
    locSql,
    'visit.scheduled_at',
    catalog,
    `${prefix}Fb`,
    'civilThroughAsOf',
  )
  const unverified = locationInstantWindowOr(
    locSql,
    'invoice.issued_at',
    catalog,
    `${prefix}Unv`,
    'civilThroughAsOf',
  )
  const merged = mergeWindows([device, service, fallback, unverified])
  return {
    whereSql: deliveredInWindowSql({
      device: device.sql,
      service: service.sql,
      serviceScheduledFallback: fallback.sql,
      unverified: unverified.sql,
    }),
    params: merged.params,
  }
}

/** Per-location civil windows on bare return and exchange columns. */
export function returnWindows(
  locSql: string,
  catalog: FinancialCatalog,
  prefix: string,
): { whereSql: string; params: Record<string, Date | number> } {
  const returned = locationInstantWindowOr(
    locSql,
    'line.returned_at',
    catalog,
    `${prefix}Ret`,
    'civilThroughAsOf',
  )
  const exchanged = locationInstantWindowOr(
    locSql,
    'line.exchanged_at',
    catalog,
    `${prefix}Ex`,
    'civilThroughAsOf',
  )
  return {
    whereSql: returnedInWindowSql({ returned: returned.sql, exchanged: exchanged.sql }),
    params: { ...returned.params, ...exchanged.params },
  }
}

/** Planner window on a bare datetime or date column. Bounds are UTC midnights. */
export function columnInRangeSql(column: string, startKey: string, endKey: string): string {
  return `${column} >= :${startKey} AND ${column} < :${endKey}`
}

export function plannerDeliveryWhere(prefix: string): string {
  const device = columnInRangeSql('line.delivered_at', `${prefix}Start`, `${prefix}End`)
  const service = columnInRangeSql('visit.visit_anchor_date', `${prefix}Start`, `${prefix}End`)
  const fallback = columnInRangeSql('visit.scheduled_at', `${prefix}Start`, `${prefix}End`)
  const unverified = columnInRangeSql('invoice.issued_at', `${prefix}Start`, `${prefix}End`)
  return deliveredInWindowSql({
    device,
    service,
    serviceScheduledFallback: fallback,
    unverified,
  })
}

export function plannerReturnWhere(prefix: string): string {
  return returnedInWindowSql({
    returned: columnInRangeSql('line.returned_at', `${prefix}Start`, `${prefix}End`),
    exchanged: columnInRangeSql('line.exchanged_at', `${prefix}Start`, `${prefix}End`),
  })
}

export function deliveryDateExpr(): string {
  return deliveredDateSql()
}

export function returnDateExpr(): string {
  return returnedDateSql()
}

export function netCentsExpr(): string {
  return netLineCentsSql()
}

/** Signed return dollars. `0` until the export check records `returned-at`. */
export function returnDollarExpr(): string {
  return returnDollarsCentsSql()
}

export function unitQtyExpr(sign: 1 | -1): string {
  const qty = 'CAST(line.quantity AS DECIMAL(12,3))'
  const eligible = unitEligibleHaidLineSql()
  return sign === 1
    ? `CASE WHEN ${eligible} THEN ${qty} ELSE 0 END`
    : `CASE WHEN ${eligible} THEN -1 * ${qty} ELSE 0 END`
}

export function locationExpr(): string {
  return attributedLocationSql('invoice.location_id')
}
