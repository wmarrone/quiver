import type { DataSource } from 'typeorm'
import { CdrAdjustment } from '../../entities/CdrAdjustment'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { countableInvoiceSql } from '@quiver/definitions'
import type { LocationInstantCentsRow, LocationInstantWindow } from './invoicedByLocationDay'

/**
 * Adjustment cents by location and adjustment date. An adjustment with no
 * invoice still counts. One with an invoice counts only when that invoice is
 * countable.
 */
export async function queryAdjustmentLocationInstants(
  dataSource: DataSource,
  params: {
    orgIds: readonly number[]
    locationIds: readonly number[]
    window: LocationInstantWindow
  },
): Promise<LocationInstantCentsRow[]> {
  if (params.orgIds.length === 0 || params.locationIds.length === 0) return []
  const locSql = 'COALESCE(adj.location_id, invoice.location_id, 0)'
  const instantSql = 'adj.adjusted_at'
  return dataSource
    .getRepository(CdrAdjustment)
    .createQueryBuilder('adj')
    .leftJoin(CdrInvoice, 'invoice', 'invoice.id = adj.invoiceId')
    .select(locSql, 'locationId')
    .addSelect(instantSql, 'metricAt')
    .addSelect('COALESCE(SUM(CAST(adj.amount_cents AS SIGNED)), 0)', 'cents')
    .where('adj.orgId IN (:...orgIds)', { orgIds: [...params.orgIds] })
    .andWhere('adj.deactivatedAt IS NULL')
    .andWhere('adj.adjusted_at IS NOT NULL')
    .andWhere(params.window.sql, params.window.params)
    .andWhere(`(adj.invoiceId IS NULL OR ${countableInvoiceSql('invoice')})`)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: [...params.locationIds] })
    .groupBy('adj.location_id')
    .addGroupBy('invoice.location_id')
    .addGroupBy(instantSql)
    .getRawMany<LocationInstantCentsRow>()
}
