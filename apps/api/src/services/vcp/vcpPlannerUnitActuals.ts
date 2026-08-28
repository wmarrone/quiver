import type { DataSource } from 'typeorm'
import { PRODUCT_TYPE_BY_KEY } from '@quiver/types'
import { CdrLineItem } from '../../entities/CdrLineItem'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { managedCareInvoiceCondition } from './vcpManagedCare'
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

export type UnitLocationRow = {
  locationId: number
  totalUnits: number
  tpaUnits: number
}

export type UnitLocationMonthRow = UnitLocationRow & {
  year: number
  /** Calendar month 1–12. */
  month: number
}

export function computeTpaUnitPercentActual(totalUnits: number, tpaUnits: number): number | null {
  if (totalUnits <= 0) {
    return null
  }
  return Math.round((tpaUnits / totalUnits) * 1000) / 10
}

/** Location-grained HAID units (incl. unattributed). Practice = SUM over locations. */
export async function queryUnitActualsByLocation(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<UnitLocationRow[]> {
  const managedCareCondition = managedCareInvoiceCondition('invoice')

  const qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin('line.invoice', 'invoice')
    .select(attributedLocationSql('invoice.locationId'), 'locationId')
    .addSelect(`COALESCE(SUM(CAST(line.quantity AS DECIMAL(12,3))), 0)`, 'totalUnits')
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${managedCareCondition} THEN CAST(line.quantity AS DECIMAL(12,3)) ELSE 0 END), 0)`,
      'tpaUnits',
    )
    .where('line.orgId IN (:...orgIds)', { orgIds: params.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere('line.typeCode = :haidTypeCode', { haidTypeCode: HAID_TYPE_CODE })
    .groupBy(attributedLocationSql('invoice.locationId'))

  applyVcpPlannerInvoiceWindow(qb, params)

  const rows = await qb.getRawMany<{
    locationId: string | number | null
    totalUnits: string | number | null
    tpaUnits: string | number | null
  }>()

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    totalUnits: parseFloat(String(row.totalUnits ?? 0)) || 0,
    tpaUnits: parseFloat(String(row.tpaUnits ?? 0)) || 0,
  }))
}

export async function queryUnitActualsByLocationMonthly(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<UnitLocationMonthRow[]> {
  const managedCareCondition = managedCareInvoiceCondition('invoice')

  const qb = dataSource
    .getRepository(CdrLineItem)
    .createQueryBuilder('line')
    .innerJoin('line.invoice', 'invoice')
    .select('YEAR(invoice.issuedAt)', 'year')
    .addSelect('MONTH(invoice.issuedAt)', 'month')
    .addSelect(attributedLocationSql('invoice.locationId'), 'locationId')
    .addSelect(`COALESCE(SUM(CAST(line.quantity AS DECIMAL(12,3))), 0)`, 'totalUnits')
    .addSelect(
      `COALESCE(SUM(CASE WHEN ${managedCareCondition} THEN CAST(line.quantity AS DECIMAL(12,3)) ELSE 0 END), 0)`,
      'tpaUnits',
    )
    .where('line.orgId IN (:...orgIds)', { orgIds: params.orgIds })
    .andWhere('line.deactivatedAt IS NULL')
    .andWhere('line.typeCode = :haidTypeCode', { haidTypeCode: HAID_TYPE_CODE })
    .groupBy('YEAR(invoice.issuedAt)')
    .addGroupBy('MONTH(invoice.issuedAt)')
    .addGroupBy(attributedLocationSql('invoice.locationId'))

  applyVcpPlannerInvoiceWindow(qb, params)

  const rows = await qb.getRawMany<{
    year: string | number
    month: string | number
    locationId: string | number | null
    totalUnits: string | number | null
    tpaUnits: string | number | null
  }>()

  return rows
    .map((row) => {
      const year = Number(row.year)
      const month = Number(row.month)
      if (!Number.isFinite(year) || !Number.isFinite(month)) return null
      return {
        year,
        month,
        locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
        totalUnits: parseFloat(String(row.totalUnits ?? 0)) || 0,
        tpaUnits: parseFloat(String(row.tpaUnits ?? 0)) || 0,
      }
    })
    .filter((row): row is UnitLocationMonthRow => row != null)
}

export async function queryVcpPlannerUnitActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerUnitActuals> {
  const byLocation = await queryUnitActualsByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))
  const totalUnits = scoped.reduce((sum, row) => sum + row.totalUnits, 0)
  const tpaUnits = scoped.reduce((sum, row) => sum + row.tpaUnits, 0)
  const totalUnitCountActual = Math.round(totalUnits)
  const tpaUnitCountActual = Math.round(tpaUnits)

  return {
    totalUnitCountActual,
    tpaUnitCountActual,
    tpaUnitPercentActual: computeTpaUnitPercentActual(totalUnitCountActual, tpaUnitCountActual),
  }
}
