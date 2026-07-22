import type { DataSource } from 'typeorm'
import type { VcpRevenueMonthlySnapshot } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { applyVcpPlannerInvoiceWindow } from './vcpPlannerInvoiceWindow'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

export type VcpPlannerRevenueParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
}

export type VcpPlannerRevenueActuals = {
  revenueCents: number
  revenueActual: number
  revenueMonthlySeries: VcpRevenueMonthlySnapshot[]
}

type RevenueMonthRow = {
  year: string | number
  month: string | number
  totalCents: string | number | null
}

export function revenueActualFromCents(revenueCents: number): number {
  return Math.round(revenueCents / 100)
}

/**
 * Single grouped query for the whole trailing window, then map onto each month
 * (zero-filling gaps). Replaces the previous per-month round-trip loop.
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

  const qb = dataSource
    .getRepository(CdrInvoice)
    .createQueryBuilder('invoice')
    .select('YEAR(invoice.issuedAt)', 'year')
    .addSelect('MONTH(invoice.issuedAt)', 'month')
    .addSelect('COALESCE(SUM(CAST(invoice.totalAmountCents AS SIGNED)), 0)', 'totalCents')
    .groupBy('YEAR(invoice.issuedAt)')
    .addGroupBy('MONTH(invoice.issuedAt)')

  applyVcpPlannerInvoiceWindow(qb, {
    orgIds: [...params.orgIds],
    window: params.window,
  })

  const rows = await qb.getRawMany<RevenueMonthRow>()

  const byMonth = new Map<string, number>()
  for (const row of rows) {
    const year = Number(row.year)
    const month = Number(row.month)
    if (!Number.isFinite(year) || !Number.isFinite(month)) continue
    // MySQL MONTH() is 1–12; eachMonthInWindow / utcMonthPeriodDates use 0-based.
    byMonth.set(`${year}-${month}`, parseInt(String(row.totalCents ?? 0), 10) || 0)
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
