import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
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

export type TpaEconomicsLocationRow = {
  locationId: number
  fitCents: number
  fitCount: number
  addlCents: number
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
 * Location-grained TPA economics numerators/denominators.
 * Practice values use pooled ratios across locations.
 */
export async function queryTpaEconomicsByLocation(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<TpaEconomicsLocationRow[]> {
  let qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin('line.invoice', 'invoice')
    .innerJoin(
      'cdr_fee_mapping',
      'fm',
      'fm.org_id = line.org_id AND fm.description = line.description',
    )
    .select(attributedLocationSql('invoice.locationId'), 'locationId')
    .addSelect(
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
    .groupBy(attributedLocationSql('invoice.locationId'))

  qb = applyVcpPlannerInvoiceWindow(qb, params)

  const rows = await qb.getRawMany<{
    locationId: string | number | null
    fitCents: string | number | null
    fitCount: string | number | null
    addlCents: string | number | null
  }>()

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    fitCents: parseInt(String(row.fitCents ?? 0), 10) || 0,
    fitCount: parseInt(String(row.fitCount ?? 0), 10) || 0,
    addlCents: parseInt(String(row.addlCents ?? 0), 10) || 0,
  }))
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
  const byLocation = await queryTpaEconomicsByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))
  const fitCents = scoped.reduce((sum, row) => sum + row.fitCents, 0)
  const fitCount = scoped.reduce((sum, row) => sum + row.fitCount, 0)
  const addlCents = scoped.reduce((sum, row) => sum + row.addlCents, 0)

  return computeTpaEconomicsActual(fitCents, fitCount, addlCents)
}
