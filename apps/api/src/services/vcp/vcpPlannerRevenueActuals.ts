import type { DataSource } from 'typeorm'
import type { VcpRevenueMonthlySnapshot } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { managedCareInvoiceCondition } from './vcpManagedCare'
import { applyVcpPlannerInvoiceWindow, invoiceActiveLineCentsSql } from './vcpPlannerInvoiceWindow'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

export type VcpPlannerRevenueParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerRevenueActuals = {
  revenueCents: number
  revenueActual: number
  revenueMonthlySeries: VcpRevenueMonthlySnapshot[]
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

export function revenueActualFromCents(revenueCents: number): number {
  return Math.round(revenueCents / 100)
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

/**
 * Single grouped query for the whole trailing window (location grain rolled up to
 * practice), then map onto each month (zero-filling gaps).
 */
export async function queryRevenueMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<VcpRevenueMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  if (params.orgIds.length === 0 || months.length === 0) {
    return months.map(({ year, month }) => {
      const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
      return { periodStart, periodEnd, revenueCents: 0, revenue: 0 }
    })
  }

  const locationRows = await queryRevenueByLocationMonthly(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scopedRows = locationRows.filter((row) => idSet == null || idSet.has(row.locationId))

  const byMonth = new Map<string, number>()
  for (const row of scopedRows) {
    const key = `${row.year}-${row.month}`
    byMonth.set(key, (byMonth.get(key) ?? 0) + row.revenueCents)
  }

  return months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    const revenueCents = byMonth.get(`${year}-${month + 1}`) ?? 0
    return {
      periodStart,
      periodEnd,
      revenueCents,
      revenue: revenueActualFromCents(revenueCents),
    }
  })
}

export async function queryVcpPlannerRevenueActuals(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<VcpPlannerRevenueActuals> {
  const revenueMonthlySeries = await queryRevenueMonthlySeries(dataSource, params)
  const revenueCents = revenueMonthlySeries.reduce((sum, point) => sum + point.revenueCents, 0)

  return {
    revenueCents,
    revenueActual: revenueActualFromCents(revenueCents),
    revenueMonthlySeries,
  }
}
