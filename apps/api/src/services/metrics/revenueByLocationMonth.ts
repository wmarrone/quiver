import type { DataSource } from 'typeorm'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from '../vcp/vcpAttributedLocation'
import {
  applyVcpPlannerInvoiceWindow,
  invoiceActiveLineCentsSql,
} from '../vcp/vcpPlannerInvoiceWindow'
import type { TrailingMonthWindow } from '../vcp/vcpTrailingWindow'
import { managedCareInvoiceCondition } from './billedChannel'

export type VcpPlannerRevenueParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type RevenueLocationMonthRow = {
  year: number
  /** Calendar month 1–12. */
  month: number
  locationId: number
  revenueCents: number
  privateCents: number
  tpaCents: number
}

type RevenueMonthRow = {
  year: string | number
  month: string | number
  locationId: string | number | null
  totalCents: string | number | null
  privateCents: string | number | null
  tpaCents: string | number | null
}

/**
 * Location-grained revenue for the trailing window (incl. unattributed).
 * Practice month totals = SUM over locations.
 */
export async function queryRevenueByLocationMonthly(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<RevenueLocationMonthRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const invoiceCents = invoiceActiveLineCentsSql('invoice')
  const qb = dataSource
    .getRepository(CdrInvoice)
    .createQueryBuilder('invoice')
    .select('YEAR(invoice.issuedAt)', 'year')
    .addSelect('MONTH(invoice.issuedAt)', 'month')
    .addSelect(attributedLocationSql('invoice.locationId'), 'locationId')
    .addSelect(`COALESCE(SUM(${invoiceCents}), 0)`, 'totalCents')
    .addSelect(
      `COALESCE(SUM(CASE WHEN NOT ${managedCareInvoiceCondition('invoice')} THEN ${invoiceCents} ELSE 0 END), 0)`,
      'privateCents',
    )
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${managedCareInvoiceCondition('invoice')} THEN ${invoiceCents} ELSE 0 END), 0)`,
      'tpaCents',
    )
    .groupBy('YEAR(invoice.issuedAt)')
    .addGroupBy('MONTH(invoice.issuedAt)')
    .addGroupBy(attributedLocationSql('invoice.locationId'))

  applyVcpPlannerInvoiceWindow(qb, {
    orgIds: [...params.orgIds],
    window: params.window,
  })

  const rows = await qb.getRawMany<RevenueMonthRow>()
  return rows
    .map((row) => {
      const year = Number(row.year)
      const month = Number(row.month)
      if (!Number.isFinite(year) || !Number.isFinite(month)) return null
      return {
        year,
        month,
        locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
        revenueCents: parseInt(String(row.totalCents ?? 0), 10) || 0,
        privateCents: parseInt(String(row.privateCents ?? 0), 10) || 0,
        tpaCents: parseInt(String(row.tpaCents ?? 0), 10) || 0,
      }
    })
    .filter((row): row is RevenueLocationMonthRow => row != null)
}
