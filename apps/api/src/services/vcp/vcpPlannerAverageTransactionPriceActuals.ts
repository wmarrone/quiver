import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { managedCareInvoiceCondition } from './vcpManagedCare'
import {
  applyPositiveInvoiceTotalFilter,
  applyVcpPlannerInvoiceWindow,
  type VcpPlannerInvoiceWindowParams,
} from './vcpPlannerInvoiceWindow'

const HAID_TYPE_CODE = PRODUCT_TYPE_BY_KEY.get('hearing_aid')!.code

export type VcpPlannerAverageTransactionPriceActuals = {
  /** Blended ATP across all qualifying HAID invoices (private + TPA). */
  averageTransactionPriceActual: number | null
  /** ATP for non-managed-care HAID invoices only. */
  privateAverageTransactionPriceActual: number | null
}

export type AtpLocationRow = {
  locationId: number
  totalCents: number
  invoiceCount: number
  privateTotalCents: number
  privateInvoiceCount: number
}

export function computeAverageTransactionPriceActual(
  totalCents: number,
  invoiceCount: number,
): number | null {
  if (invoiceCount <= 0) {
    return null
  }
  return Math.round(totalCents / invoiceCount / 100)
}

/**
 * Location-grained ATP numerators/denominators.
 * Practice ATP = pooled ratio (sum cents / sum counts), not average-of-averages.
 */
export async function queryAverageTransactionPriceByLocation(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<AtpLocationRow[]> {
  const managedCareCondition = managedCareInvoiceCondition('invoice')
  const haidLineExistsCondition = `EXISTS (
    SELECT 1 FROM cdr_line_item line
    WHERE line.invoice_id = invoice.id
      AND line.org_id = invoice.org_id
      AND line.deactivated_at IS NULL
      AND line.type_code = :haidTypeCode
  )`

  let qb = dataSource
    .getRepository(CdrInvoice)
    .createQueryBuilder('invoice')
    .select(attributedLocationSql('invoice.locationId'), 'locationId')
    .addSelect('COALESCE(SUM(CAST(invoice.totalAmountCents AS SIGNED)), 0)', 'totalCents')
    .addSelect('COUNT(DISTINCT invoice.id)', 'invoiceCount')
    .addSelect(
      `COALESCE(SUM(CASE WHEN NOT ${managedCareCondition} THEN CAST(invoice.totalAmountCents AS SIGNED) ELSE 0 END), 0)`,
      'privateTotalCents',
    )
    .addSelect(
      `COUNT(DISTINCT CASE WHEN NOT ${managedCareCondition} THEN invoice.id END)`,
      'privateInvoiceCount',
    )
    .where(haidLineExistsCondition, { haidTypeCode: HAID_TYPE_CODE })
    .groupBy(attributedLocationSql('invoice.locationId'))

  qb = applyVcpPlannerInvoiceWindow(qb, params)
  qb = applyPositiveInvoiceTotalFilter(qb, { invoiceAlias: 'invoice' })

  const rows = await qb.getRawMany<{
    locationId: string | number | null
    totalCents: string | number | null
    invoiceCount: string | number | null
    privateTotalCents: string | number | null
    privateInvoiceCount: string | number | null
  }>()

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    totalCents: parseInt(String(row.totalCents ?? 0), 10) || 0,
    invoiceCount: parseInt(String(row.invoiceCount ?? 0), 10) || 0,
    privateTotalCents: parseInt(String(row.privateTotalCents ?? 0), 10) || 0,
    privateInvoiceCount: parseInt(String(row.privateInvoiceCount ?? 0), 10) || 0,
  }))
}

export async function queryVcpPlannerAverageTransactionPriceActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerAverageTransactionPriceActuals> {
  const byLocation = await queryAverageTransactionPriceByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))
  const totalCents = scoped.reduce((sum, row) => sum + row.totalCents, 0)
  const invoiceCount = scoped.reduce((sum, row) => sum + row.invoiceCount, 0)
  const privateTotalCents = scoped.reduce((sum, row) => sum + row.privateTotalCents, 0)
  const privateInvoiceCount = scoped.reduce((sum, row) => sum + row.privateInvoiceCount, 0)

  return {
    averageTransactionPriceActual: computeAverageTransactionPriceActual(totalCents, invoiceCount),
    privateAverageTransactionPriceActual: computeAverageTransactionPriceActual(
      privateTotalCents,
      privateInvoiceCount,
    ),
  }
}
