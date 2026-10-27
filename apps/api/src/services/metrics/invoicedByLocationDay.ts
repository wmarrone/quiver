import type { DataSource } from 'typeorm'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { attributedLocationSql } from '../vcp/vcpAttributedLocation'
import { activeLineSql, countableInvoiceSql } from '@quiver/definitions'

export type LocationInstantWindow = {
  sql: string
  params: Record<string, unknown>
}

export type LocationInstantCentsRow = {
  locationId: string | number | null
  metricAt: Date | string | null
  cents: string | number | null
}

/**
 * Invoiced dollars: active line cents on countable invoices, by attributed
 * location and service date (`issued_at`). Both this query and planner revenue
 * apply the countable-invoice and active-line scope. QVR-109 changes the
 * planner revenue basis, so the two figures are not the same calculation.
 */
export async function queryInvoicedLocationInstants(
  dataSource: DataSource,
  params: {
    orgIds: readonly number[]
    locationIds: readonly number[]
    window: LocationInstantWindow
  },
): Promise<LocationInstantCentsRow[]> {
  if (params.orgIds.length === 0 || params.locationIds.length === 0) return []
  const locSql = attributedLocationSql('invoice.location_id')
  const instantSql = 'invoice.issued_at'
  return dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin(CdrInvoice, 'invoice', 'invoice.id = line.invoiceId')
    .select(locSql, 'locationId')
    .addSelect(instantSql, 'metricAt')
    .addSelect('COALESCE(SUM(CAST(line.total_amount_cents AS SIGNED)), 0)', 'cents')
    .where('invoice.orgId IN (:...orgIds)', { orgIds: [...params.orgIds] })
    .andWhere(activeLineSql('line'))
    .andWhere(countableInvoiceSql('invoice'))
    .andWhere('invoice.issued_at IS NOT NULL')
    .andWhere(params.window.sql, params.window.params)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: [...params.locationIds] })
    .groupBy('invoice.location_id')
    .addGroupBy(instantSql)
    .getRawMany<LocationInstantCentsRow>()
}
