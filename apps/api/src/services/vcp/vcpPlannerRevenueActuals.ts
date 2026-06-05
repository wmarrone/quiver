import type { DataSource } from 'typeorm'
import type { VcpRevenueMonthlySnapshot } from '@quiver/types'
import { CdrInvoice } from '../../entities/CdrInvoice'
import { applyVcpPlannerInvoiceRange } from './vcpPlannerInvoiceWindow'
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

export function revenueActualFromCents(revenueCents: number): number {
  return Math.round(revenueCents / 100)
}

export async function queryRevenueCentsForMonth(
  dataSource: DataSource,
  orgIds: readonly number[],
  year: number,
  month: number,
): Promise<number> {
  const startInclusive = new Date(Date.UTC(year, month, 1, 0, 0, 0, 0))
  const endExclusive = new Date(Date.UTC(year, month + 1, 1, 0, 0, 0, 0))

  const raw = await applyVcpPlannerInvoiceRange(
    dataSource
      .getRepository(CdrInvoice)
      .createQueryBuilder('invoice')
      .select('COALESCE(SUM(CAST(invoice.totalAmountCents AS SIGNED)), 0)', 'totalCents'),
    { orgIds: [...orgIds], startInclusive, endExclusive },
  ).getRawOne<{ totalCents: string | number | null }>()

  return parseInt(String(raw?.totalCents ?? 0), 10) || 0
}

export async function queryRevenueMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerRevenueParams,
): Promise<VcpRevenueMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  const series: VcpRevenueMonthlySnapshot[] = []

  for (const { year, month } of months) {
    const revenueCents = await queryRevenueCentsForMonth(dataSource, params.orgIds, year, month)
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    series.push({
      periodStart,
      periodEnd,
      revenueCents,
      revenue: revenueActualFromCents(revenueCents),
    })
  }

  return series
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
