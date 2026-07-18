import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrLineItem } from '../../entities/CdrLineItem'
import {
  applyVcpPlannerInvoiceWindow,
  type VcpPlannerInvoiceWindowParams,
} from './vcpPlannerInvoiceWindow'

const FEE_TYPE_CODE = PRODUCT_TYPE_BY_KEY.get('fee')!.code

export type VcpPlannerTpaEconomicsActuals = {
  /** Average mapped TPA fitting-fee line amount, whole USD. */
  tpaFitFeeActual: number | null
  /**
   * Average mapped TPA add-on revenue per fitting-fee line in the window,
   * whole USD (total add-on cents ÷ fitting-fee line count).
   */
  tpaAddlRevenueActual: number | null
}

export function computeTpaEconomicsActual(
  fitCents: number,
  fitCount: number,
  addlCents: number,
): VcpPlannerTpaEconomicsActuals {
  if (fitCount <= 0) {
    return { tpaFitFeeActual: null, tpaAddlRevenueActual: null }
  }
  return {
    tpaFitFeeActual: Math.round(fitCents / fitCount / 100),
    tpaAddlRevenueActual: Math.round(addlCents / fitCount / 100),
  }
}

/**
 * Fit fee and add-on revenue from FEE lines mapped via cdr_fee_mapping.
 *
 * TPA fittings typically post as a $0 HAID device invoice plus a separate FEE
 * invoice. Role mapping is the TPA signal — no HAID-line or managed-care
 * requirement. Testing fees are mapped but not surfaced here yet.
 */
export async function queryVcpPlannerTpaEconomicsActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerTpaEconomicsActuals> {
  let qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin('line.invoice', 'invoice')
    .innerJoin(
      'cdr_fee_mapping',
      'fm',
      'fm.org_id = line.org_id AND fm.description = line.description',
    )
    .select(
      `COALESCE(SUM(CASE WHEN fm.fee_role = 'tpa_fitting_fee' THEN CAST(line.total_amount_cents AS SIGNED) ELSE 0 END), 0)`,
      'fitCents',
    )
    .addSelect(
      `COALESCE(SUM(CASE WHEN fm.fee_role = 'tpa_fitting_fee' THEN 1 ELSE 0 END), 0)`,
      'fitCount',
    )
    .addSelect(
      `COALESCE(SUM(CASE WHEN fm.fee_role = 'tpa_addl' THEN CAST(line.total_amount_cents AS SIGNED) ELSE 0 END), 0)`,
      'addlCents',
    )
    .where('line.deactivatedAt IS NULL')
    .andWhere('line.typeCode = :feeType', { feeType: FEE_TYPE_CODE })
    .andWhere('CAST(line.totalAmountCents AS SIGNED) > 0')

  qb = applyVcpPlannerInvoiceWindow(qb, params)

  const raw = await qb.getRawOne<{
    fitCents: string | number | null
    fitCount: string | number | null
    addlCents: string | number | null
  }>()

  const fitCents = parseInt(String(raw?.fitCents ?? 0), 10) || 0
  const fitCount = parseInt(String(raw?.fitCount ?? 0), 10) || 0
  const addlCents = parseInt(String(raw?.addlCents ?? 0), 10) || 0

  return computeTpaEconomicsActual(fitCents, fitCount, addlCents)
}
