import { type DataSource } from 'typeorm'
import type { RptLocationMonthlyHoursSnapshot } from '@quiver/types'
import {
  calendarMonthFromUtcMonthIndex,
  calendarMonthKey,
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
  locationIds?: number[]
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

  const months = eachMonthInWindow(params.window).map(({ year, month }) =>
    calendarMonthFromUtcMonthIndex(year, month),
  )

  const hoursService = createRptProviderHoursService(dataSource)
  const byMonth = await hoursService.sumRollupLocationHoursForMonths(params.orgIds, months, {
    locationIds: params.locationIds,
  })

  const series: RptLocationMonthlyHoursSnapshot[] = months.map((calendarMonth) => {
    const { periodStart, periodEnd } = calendarMonthPeriodDates(calendarMonth)
    return {
      periodStart,
      periodEnd,
      hours: byMonth.get(calendarMonthKey(calendarMonth.year, calendarMonth.month)) ?? 0,
    }
  })

  return {
    hoursAvailableActual: sumHours(series.map((point) => point.hours)),
    hoursAvailableMonthlySeries: series,
  }
}

export type HoursLocationMonthRow = {
  locationId: number
  year: number
  month: number
  hours: number
}

/** Location-month hours for completed-month assemble. One batch, then partition by unit. */
export async function queryHoursByLocationMonthly(
  dataSource: DataSource,
  params: VcpPlannerHoursAvailableParams,
): Promise<HoursLocationMonthRow[]> {
  if (params.orgIds.length === 0) return []
  const months = eachMonthInWindow(params.window).map(({ year, month }) =>
    calendarMonthFromUtcMonthIndex(year, month),
  )
  const hoursService = createRptProviderHoursService(dataSource)
  return hoursService.listRollupLocationMonthHours(params.orgIds, months, {
    locationIds: params.locationIds,
  })
}
