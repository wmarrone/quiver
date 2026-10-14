import type { RptLocationMonthlyHoursSnapshot } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { VISIT_ANCHOR_DATE_SQL } from './vcpHearingTestEvents'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'
import { sqlVisitTimeEligibleStatuses, VISIT_DURATION_MINUTES_SQL } from './vcpVisitDuration'

export type VcpPlannerUsedProviderHoursParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerUsedProviderHoursActuals = {
  /** Sum of qualifying visit durations in the window, whole hours. */
  usedProviderHoursActual: number | null
  /** Monthly used hours rolled up across practice orgs; empty when no orgs. */
  usedProviderHoursMonthlySeries: RptLocationMonthlyHoursSnapshot[]
}

export type UsedProviderHoursLocationRow = {
  locationId: number
  totalMinutes: number
}

export type UsedProviderHoursLocationMonthRow = {
  year: number
  /** 1-based calendar month (MySQL MONTH()). */
  month: number
  locationId: number
  totalMinutes: number
}

export function computeUsedProviderHoursActual(
  totalMinutes: number,
): Pick<VcpPlannerUsedProviderHoursActuals, 'usedProviderHoursActual'> {
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) {
    return { usedProviderHoursActual: null }
  }
  return { usedProviderHoursActual: Math.round(totalMinutes / 60) }
}

/** Utilization % (0–100) from used ÷ available hours; null when either side is missing/zero. */
export function computeUtilizationActual(
  usedProviderHoursActual: number | null,
  hoursAvailableActual: number | null,
): number | null {
  if (
    usedProviderHoursActual == null ||
    hoursAvailableActual == null ||
    hoursAvailableActual <= 0
  ) {
    return null
  }
  return Math.round((100 * usedProviderHoursActual) / hoursAvailableActual)
}

function emptyMonthlySeries(window: TrailingMonthWindow): RptLocationMonthlyHoursSnapshot[] {
  return eachMonthInWindow(window).map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return { periodStart, periodEnd, hours: 0 }
  })
}

export function assembleUsedProviderHoursMonthlySeries(
  window: TrailingMonthWindow,
  rows: readonly UsedProviderHoursLocationMonthRow[],
): RptLocationMonthlyHoursSnapshot[] {
  const byMonth = new Map<string, number>()
  for (const row of rows) {
    const key = `${row.year}-${row.month}`
    byMonth.set(key, (byMonth.get(key) ?? 0) + row.totalMinutes)
  }
  return eachMonthInWindow(window).map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    const totalMinutes = byMonth.get(`${year}-${month + 1}`) ?? 0
    return {
      periodStart,
      periodEnd,
      hours: Math.round(totalMinutes / 60),
    }
  })
}

/** Location-grained used minutes (incl. unattributed). Practice = SUM over locations. */
export async function queryUsedProviderMinutesByLocation(
  dataSource: DataSource,
  params: VcpPlannerUsedProviderHoursParams,
): Promise<UsedProviderHoursLocationRow[]> {
  const monthly = await queryUsedProviderMinutesByLocationMonthly(dataSource, params)
  const byLocation = new Map<number, number>()
  for (const row of monthly) {
    byLocation.set(row.locationId, (byLocation.get(row.locationId) ?? 0) + row.totalMinutes)
  }
  return [...byLocation.entries()].map(([locationId, totalMinutes]) => ({
    locationId,
    totalMinutes,
  }))
}

/** Location × month used minutes (incl. unattributed). */
export async function queryUsedProviderMinutesByLocationMonthly(
  dataSource: DataSource,
  params: VcpPlannerUsedProviderHoursParams,
): Promise<UsedProviderHoursLocationMonthRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const eligibleStatuses = sqlVisitTimeEligibleStatuses()
  const rows = await dataSource.query<
    Array<{
      year: string | number | null
      month: string | number | null
      locationId: string | number | null
      totalMinutes: string | number | null
    }>
  >(
    `
    SELECT YEAR(${VISIT_ANCHOR_DATE_SQL}) AS year,
      MONTH(${VISIT_ANCHOR_DATE_SQL}) AS month,
      ${attributedLocationSql('visit.location_id')} AS locationId,
      COALESCE(SUM(${VISIT_DURATION_MINUTES_SQL}), 0) AS totalMinutes
    FROM cdr_visit visit
    LEFT JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
      AND apt.org_id = visit.org_id
      AND apt.deactivated_at IS NULL
    WHERE visit.org_id IN (?)
      AND visit.deactivated_at IS NULL
      AND visit.provider_ehr_user_id IS NOT NULL
      AND visit.status IN (${eligibleStatuses})
      AND ${VISIT_ANCHOR_DATE_SQL} IS NOT NULL
      AND ${VISIT_ANCHOR_DATE_SQL} >= ?
      AND ${VISIT_ANCHOR_DATE_SQL} < ?
      AND ${VISIT_DURATION_MINUTES_SQL} IS NOT NULL
      AND ${VISIT_DURATION_MINUTES_SQL} > 0
    GROUP BY YEAR(${VISIT_ANCHOR_DATE_SQL}), MONTH(${VISIT_ANCHOR_DATE_SQL}),
      ${attributedLocationSql('visit.location_id')}
    `,
    [params.orgIds, params.window.startDateInclusive, params.window.endDateExclusive],
  )

  return rows
    .map((row) => {
      const year = Number(row.year)
      const month = Number(row.month)
      if (!Number.isFinite(year) || !Number.isFinite(month)) return null
      return {
        year,
        month,
        locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
        totalMinutes: Number(row.totalMinutes ?? 0) || 0,
      }
    })
    .filter((row): row is UsedProviderHoursLocationMonthRow => row != null)
}

/**
 * Sum of delivered provider time from qualifying visits in the window
 * (eligible statuses, provider set, positive resolvable duration).
 * Matches the visit-eligibility filters used by visit-time actuals.
 */
export async function queryVcpPlannerUsedProviderHoursActuals(
  dataSource: DataSource,
  params: VcpPlannerUsedProviderHoursParams,
): Promise<VcpPlannerUsedProviderHoursActuals> {
  if (params.orgIds.length === 0) {
    return {
      usedProviderHoursActual: null,
      usedProviderHoursMonthlySeries: emptyMonthlySeries(params.window),
    }
  }

  const byLocationMonth = await queryUsedProviderMinutesByLocationMonthly(dataSource, params)
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocationMonth.filter((row) => idSet == null || idSet.has(row.locationId))
  const totalMinutes = scoped.reduce((sum, row) => sum + row.totalMinutes, 0)
  return {
    ...computeUsedProviderHoursActual(totalMinutes),
    usedProviderHoursMonthlySeries: assembleUsedProviderHoursMonthlySeries(params.window, scoped),
  }
}
