import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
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

export function computeAverageTransactionPriceActual(
  totalCents: number,
  invoiceCount: number,
): number | null {
  if (invoiceCount <= 0) {
    return null
  }
  return Math.round(totalCents / invoiceCount / 100)
}

export async function queryVcpPlannerAverageTransactionPriceActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerAverageTransactionPriceActuals> {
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
    .select('COALESCE(SUM(CAST(invoice.totalAmountCents AS SIGNED)), 0)', 'totalCents')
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

  qb = applyVcpPlannerInvoiceWindow(qb, params)
  qb = applyPositiveInvoiceTotalFilter(qb, { invoiceAlias: 'invoice' })

  const raw = await qb.getRawOne<{
    totalCents: string | number | null
    invoiceCount: string | number | null
    privateTotalCents: string | number | null
    privateInvoiceCount: string | number | null
  }>()

  const totalCents = parseInt(String(raw?.totalCents ?? 0), 10) || 0
  const invoiceCount = parseInt(String(raw?.invoiceCount ?? 0), 10) || 0
  const privateTotalCents = parseInt(String(raw?.privateTotalCents ?? 0), 10) || 0
  const privateInvoiceCount = parseInt(String(raw?.privateInvoiceCount ?? 0), 10) || 0

  return {
    averageTransactionPriceActual: computeAverageTransactionPriceActual(totalCents, invoiceCount),
    privateAverageTransactionPriceActual: computeAverageTransactionPriceActual(
      privateTotalCents,
      privateInvoiceCount,
    ),
  }
}
