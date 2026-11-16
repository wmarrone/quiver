import type { FinancialCatalog } from '../financial/financialCatalog'
import {
  deliveryDateExpr,
  deliveryWindows,
  locationExpr,
  netCentsExpr,
  passesDeliverySql,
  returnDateExpr,
  returnDollarExpr,
  returnWindows,
} from './deliveredQuery'

export type DeliveredLedgerSql = {
  locSql: string
  whereSql: string
  amountSql: string
  dateSql: string
  params: Record<string, Date | number>
}

/**
 * An invoice is in the delivered ledger when one of its lines was delivered in
 * the window or returned in the window. `amountSql` is that window's before-tax
 * contribution, not the invoice total. The card does not subtract concessions.
 */
export function deliveredLedgerSql(catalog: FinancialCatalog, prefix: string): DeliveredLedgerSql {
  const locSql = locationExpr()
  const delivery = deliveryWindows(locSql, catalog, `${prefix}D`)
  const returned = returnWindows(locSql, catalog, `${prefix}R`)
  const returnMatch = `(${returned.whereSql} AND ${passesDeliverySql()})`
  const whereSql = `(${delivery.whereSql} OR ${returnMatch})`
  const amountSql = `(CASE WHEN ${delivery.whereSql} THEN ${netCentsExpr()} ELSE 0 END + CASE WHEN ${returnMatch} THEN ${returnDollarExpr()} ELSE 0 END)`
  const dateSql = `CASE WHEN ${delivery.whereSql} THEN ${deliveryDateExpr()} ELSE ${returnDateExpr()} END`
  return {
    locSql,
    whereSql,
    amountSql,
    dateSql,
    params: { ...delivery.params, ...returned.params },
  }
}
