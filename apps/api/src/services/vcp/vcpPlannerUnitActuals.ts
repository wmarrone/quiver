import type { DataSource } from 'typeorm'
import {
  queryDeliveredByLocationMonth,
  type VcpPlannerInvoiceWindowParams,
} from '../metrics/deliveredEvents'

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

function sumUnits(rows: UnitLocationMonthRow[]): UnitLocationRow[] {
  const byLocation = new Map<number, UnitLocationRow>()
  for (const row of rows) {
    const existing = byLocation.get(row.locationId) ?? {
      locationId: row.locationId,
      totalUnits: 0,
      tpaUnits: 0,
    }
    existing.totalUnits += row.totalUnits
    existing.tpaUnits += row.tpaUnits
    byLocation.set(row.locationId, existing)
  }
  return [...byLocation.values()]
}

/** Location-grained HAID units (incl. unattributed). Practice = SUM over locations. */
export async function queryUnitActualsByLocation(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<UnitLocationRow[]> {
  return sumUnits(await queryUnitActualsByLocationMonthly(dataSource, params))
}

/** Location- and month-grained HAID units. */
export async function queryUnitActualsByLocationMonthly(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<UnitLocationMonthRow[]> {
  const rows = await queryDeliveredByLocationMonth(dataSource, params)
  return rows.map((row) => ({
    year: row.year,
    month: row.month,
    locationId: row.locationId,
    totalUnits: row.units,
    tpaUnits: row.tpaUnits,
  }))
}

/** Practice HAID units for one trailing window. */
export async function queryVcpPlannerUnitActuals(
  dataSource: DataSource,
  params: VcpPlannerInvoiceWindowParams,
): Promise<VcpPlannerUnitActuals> {
  const byLocation = await queryUnitActualsByLocation(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))
  const totalUnitCountActual = scoped.reduce((sum, row) => sum + row.totalUnits, 0)
  const tpaUnitCountActual = scoped.reduce((sum, row) => sum + row.tpaUnits, 0)
  return {
    totalUnitCountActual,
    tpaUnitCountActual,
    tpaUnitPercentActual: computeTpaUnitPercentActual(totalUnitCountActual, tpaUnitCountActual),
  }
}
