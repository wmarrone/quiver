import type { DataSource } from 'typeorm'
import { deliveredUnverifiedBranchSql } from '@quiver/definitions'
import type { FinancialCatalog } from '../financial/financialCatalog'
import { asDate, asLocationId } from '../financial/financialParse'
import { parseCents } from '../financial/financialCents'
import {
  deliveryDateExpr,
  deliveryWindows,
  lineItemQuery,
  locationExpr,
  netCentsExpr,
  passesDeliverySql,
  returnDateExpr,
  returnDollarExpr,
  returnWindows,
} from './deliveredQuery'

export type DeliveredDayRow = {
  locationId: number
  instant: Date
  cents: number
  unverifiedCents: number
}

type DayRaw = {
  locationId: string | number | null
  metricAt: Date | string | null
  cents: string | number | null
  unverifiedCents: string | number | null
}

async function dayRows(
  dataSource: DataSource,
  catalog: FinancialCatalog,
  kind: 'delivery' | 'return',
): Promise<DeliveredDayRow[]> {
  const loc = locationExpr()
  const windows =
    kind === 'delivery' ? deliveryWindows(loc, catalog, 'del') : returnWindows(loc, catalog, 'ret')
  const dateExpr = kind === 'delivery' ? deliveryDateExpr() : returnDateExpr()
  const cents = kind === 'delivery' ? netCentsExpr() : returnDollarExpr()
  const where =
    kind === 'delivery' ? windows.whereSql : `(${windows.whereSql} AND ${passesDeliverySql()})`
  const unverified = `CASE WHEN ${deliveredUnverifiedBranchSql()} THEN ${cents} ELSE 0 END`
  const rows = await lineItemQuery(dataSource)
    .select(loc, 'locationId')
    .addSelect(dateExpr, 'metricAt')
    .addSelect(`COALESCE(SUM(${cents}), 0)`, 'cents')
    .addSelect(`COALESCE(SUM(${unverified}), 0)`, 'unverifiedCents')
    .andWhere('invoice.org_id IN (:...orgIds)', { orgIds: catalog.orgIds })
    .andWhere(`${loc} IN (:...locationIds)`, { locationIds: catalog.locationIds })
    .andWhere(where, windows.params)
    .groupBy(loc)
    .addGroupBy(dateExpr)
    .getRawMany<DayRaw>()
  const out: DeliveredDayRow[] = []
  for (const row of rows) {
    const instant = asDate(row.metricAt)
    if (instant == null) continue
    out.push({
      locationId: asLocationId(row.locationId),
      instant,
      cents: parseCents(row.cents),
      unverifiedCents: parseCents(row.unverifiedCents),
    })
  }
  return out
}

/** Delivery-day cents plus return-day cents. Dates are calendar dates (civil fold). */
export async function queryDeliveredDayRows(
  dataSource: DataSource,
  catalog: FinancialCatalog,
): Promise<DeliveredDayRow[]> {
  const [delivered, returned] = await Promise.all([
    dayRows(dataSource, catalog, 'delivery'),
    dayRows(dataSource, catalog, 'return'),
  ])
  return [...delivered, ...returned]
}
