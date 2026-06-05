import type { DataSource } from 'typeorm'
import type { RptLocationMonthlyHoursSnapshot } from '@quiver/types'
import {
  calendarMonthFromUtcMonthIndex,
  calendarMonthPeriodDates,
  createRptProviderHoursService,
  sumHours,
} from '../rpt/rptProviderHoursService'
import { eachMonthInWindow, type TrailingMonthWindow } from './vcpTrailingWindow'

export type VcpPlannerHoursAvailableActuals = {
  hoursAvailableActual: number | null
  hoursAvailableMonthlySeries: RptLocationMonthlyHoursSnapshot[]
}

export type VcpPlannerHoursAvailableParams = {
  orgIds: readonly number[]
  window: TrailingMonthWindow
}

export async function queryVcpPlannerHoursAvailableActuals(
  dataSource: DataSource,
  params: VcpPlannerHoursAvailableParams,
): Promise<VcpPlannerHoursAvailableActuals> {
  if (params.orgIds.length === 0) {
    return {
      hoursAvailableActual: null,
      hoursAvailableMonthlySeries: [],
    }
  }

  const hoursService = createRptProviderHoursService(dataSource)
  const months = eachMonthInWindow(params.window)
  const series: RptLocationMonthlyHoursSnapshot[] = []

  for (const { year, month: monthIndex0 } of months) {
    const calendarMonth = calendarMonthFromUtcMonthIndex(year, monthIndex0)
    const hours = await hoursService.sumRollupLocationHoursForMonth(
      params.orgIds,
      calendarMonth.year,
      calendarMonth.month,
    )
    const { periodStart, periodEnd } = calendarMonthPeriodDates(calendarMonth)
    series.push({ periodStart, periodEnd, hours })
  }

  return {
    hoursAvailableActual: sumHours(series.map((point) => point.hours)),
    hoursAvailableMonthlySeries: series,
  }
}
