import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrLineItem } from '../../entities/CdrLineItem'
import {
  applyVcpPlannerInvoiceWindow,
  type VcpPlannerInvoiceWindowParams,
} from './vcpPlannerInvoiceWindow'

const HAID_TYPE_CODE = PRODUCT_TYPE_BY_KEY.get('hearing_aid')!.code

export type VcpPlannerUnitActuals = {
  totalUnitCountActual: number
  tpaUnitCountActual: number
  tpaUnitPercentActual: number | null
}

export function computeTpaUnitPercentActual(totalUnits: number, tpaUnits: number): number | null {
  if (totalUnits <= 0) {
    return null
  }
  return Math.round((tpaUnits / totalUnits) * 1000) / 10
}

export async function queryVcpPlannerUnitActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerUnitActuals> {
  const managedCareCondition = `(
    invoice.managed_care_plan IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM cdr_payment payment
      WHERE payment.invoice_id = invoice.id
        AND payment.org_id = invoice.org_id
        AND payment.deactivated_at IS NULL
        AND payment.managed_care_plan IS NOT NULL
    )
  )`

  const qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin('line.invoice', 'invoice')
    .select(`COALESCE(SUM(CAST(line.quantity AS DECIMAL(12,3))), 0)`, 'totalUnits')
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${managedCareCondition} THEN CAST(line.quantity AS DECIMAL(12,3)) ELSE 0 END), 0)`,
      'tpaUnits',
    )
    .where('line.orgId IN (:...orgIds)', { orgIds: params.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere('line.typeCode = :haidTypeCode', { haidTypeCode: HAID_TYPE_CODE })

  applyVcpPlannerInvoiceWindow(qb, params)

  const raw = await qb.getRawOne<{
    totalUnits: string | number | null
    tpaUnits: string | number | null
  }>()
  const totalUnits = parseFloat(String(raw?.totalUnits ?? 0)) || 0
  const tpaUnits = parseFloat(String(raw?.tpaUnits ?? 0)) || 0
  const totalUnitCountActual = Math.round(totalUnits)
  const tpaUnitCountActual = Math.round(tpaUnits)

  return {
    totalUnitCountActual,
    tpaUnitCountActual,
    tpaUnitPercentActual: computeTpaUnitPercentActual(totalUnitCountActual, tpaUnitCountActual),
  }
}
