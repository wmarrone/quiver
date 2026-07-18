import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { managedCareInvoiceCondition } from './vcpManagedCare'
import {
  applyPositiveInvoiceTotalFilter,
  applyVcpPlannerInvoiceWindow,
  type VcpPlannerInvoiceWindowParams,
} from './vcpPlannerInvoiceWindow'

const HAID_TYPE_CODE = PRODUCT_TYPE_BY_KEY.get('hearing_aid')!.code

export type VcpPlannerTpaEconomicsActuals = {
  /** Average HAID line revenue per managed-care HAID invoice, whole USD. */
  tpaFitFeeActual: number | null
  /** Average non-HAID line revenue per managed-care HAID invoice, whole USD. */
  tpaAddlRevenueActual: number | null
}

export function computeTpaEconomicsActual(
  haidCents: number,
  addlCents: number,
  invoiceCount: number,
): VcpPlannerTpaEconomicsActuals {
  if (invoiceCount <= 0) {
    return { tpaFitFeeActual: null, tpaAddlRevenueActual: null }
  }
  return {
    tpaFitFeeActual: Math.round(haidCents / invoiceCount / 100),
    tpaAddlRevenueActual: Math.round(addlCents / invoiceCount / 100),
  }
}

/**
 * Fit fee and add-on revenue from managed-care invoices that contain at least
 * one HAID line. Denominator is distinct such invoices; numerators are HAID vs
 * non-HAID line totals on those invoices.
 */
export async function queryVcpPlannerTpaEconomicsActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerTpaEconomicsActuals> {
  const managedCareCondition = managedCareInvoiceCondition('invoice')
  const haidLineExistsCondition = `EXISTS (
    SELECT 1 FROM cdr_line_item haid
    WHERE haid.invoice_id = invoice.id
      AND haid.org_id = invoice.org_id
      AND haid.deactivated_at IS NULL
      AND haid.type_code = :haidTypeCode
  )`

  let qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin('line.invoice', 'invoice')
    .select('COUNT(DISTINCT invoice.id)', 'invoiceCount')
    .addSelect(
      `COALESCE(SUM(CASE WHEN line.typeCode = :haidTypeCode THEN CAST(line.totalAmountCents AS SIGNED) ELSE 0 END), 0)`,
      'haidCents',
    )
    .addSelect(
      `COALESCE(SUM(CASE WHEN line.typeCode IS NULL OR line.typeCode <> :haidTypeCode THEN CAST(line.totalAmountCents AS SIGNED) ELSE 0 END), 0)`,
      'addlCents',
    )
    .where('line.deactivatedAt IS NULL')
    .andWhere(managedCareCondition)
    .andWhere(haidLineExistsCondition, { haidTypeCode: HAID_TYPE_CODE })

  qb = applyVcpPlannerInvoiceWindow(qb, params)
  qb = applyPositiveInvoiceTotalFilter(qb, { invoiceAlias: 'invoice' })

  const raw = await qb.getRawOne<{
    invoiceCount: string | number | null
    haidCents: string | number | null
    addlCents: string | number | null
  }>()

  const invoiceCount = parseInt(String(raw?.invoiceCount ?? 0), 10) || 0
  const haidCents = parseInt(String(raw?.haidCents ?? 0), 10) || 0
  const addlCents = parseInt(String(raw?.addlCents ?? 0), 10) || 0

  return computeTpaEconomicsActual(haidCents, addlCents, invoiceCount)
}
