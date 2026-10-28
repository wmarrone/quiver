import type { DataSource } from 'typeorm'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { CdrPayment } from '../../entities/CdrPayment'
import { countableInvoiceSql } from '@quiver/definitions'
import {
  billingInboundCentsSql,
  billingRefundOutflowCentsSql,
  billingTransactionSignedCentsSql,
} from '../cdr/billingTransactionSignedCents'
import { collectedFamilyScanInvoiceWhere, draftInvoiceWhere } from './invoiceScope'
import type { LocationInstantWindow } from './invoicedByLocationDay'

export type CollectedFamilyRow = {
  locationId: string | number | null
  metricAt: Date | string | null
  collectedCents: string | number | null
  refundsCents: string | number | null
  draftPaymentsCents: string | number | null
}

/**
 * Collected, refunds, and draft payments for one location-instant window.
 * The caller owns the org and location predicates' window SQL.
 */
export async function queryCollectedFamilyInstants(
  dataSource: DataSource,
  params: {
    orgIds: readonly number[]
    locationIds: readonly number[]
    window: LocationInstantWindow
  },
): Promise<CollectedFamilyRow[]> {
  if (params.orgIds.length === 0 || params.locationIds.length === 0) return []
  const locSql = 'COALESCE(payment.location_id, invoice.location_id, 0)'
  const instantSql = 'payment.paid_at'
  const liveInvoice = `(payment.invoice_id IS NULL OR ${countableInvoiceSql('invoice')})`
  const signed = billingTransactionSignedCentsSql('payment')
  const inbound = billingInboundCentsSql('payment')
  const refundOutflow = billingRefundOutflowCentsSql('payment')
  const scan = `(payment.invoice_id IS NULL OR ${collectedFamilyScanInvoiceWhere('invoice')})`
  return dataSource
    .getRepository(CdrPayment)
    .createQueryBuilder('payment')
    .leftJoin(CdrInvoice, 'invoice', 'invoice.id = payment.invoiceId')
    .select(locSql, 'locationId')
    .addSelect(instantSql, 'metricAt')
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${liveInvoice} THEN ${signed} ELSE 0 END), 0)`,
      'collectedCents',
    )
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${liveInvoice} THEN ${refundOutflow} ELSE 0 END), 0)`,
      'refundsCents',
    )
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${draftInvoiceWhere('invoice')} THEN ${inbound} ELSE 0 END), 0)`,
      'draftPaymentsCents',
    )
    .where('payment.orgId IN (:...orgIds)', { orgIds: [...params.orgIds] })
    .andWhere('payment.deactivatedAt IS NULL')
    .andWhere('payment.paid_at IS NOT NULL')
    .andWhere(params.window.sql, params.window.params)
    .andWhere(scan)
    .andWhere(`${locSql} IN (:...locationIds)`, { locationIds: [...params.locationIds] })
    .groupBy('payment.location_id')
    .addGroupBy('invoice.location_id')
    .addGroupBy(instantSql)
    .getRawMany<CollectedFamilyRow>()
}
