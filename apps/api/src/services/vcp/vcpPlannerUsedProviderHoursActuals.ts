import type { DataSource } from 'typeorm'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { VISIT_ANCHOR_SQL } from './vcpHearingTestEvents'
import type { TrailingMonthWindow } from './vcpTrailingWindow'
import { sqlVisitTimeEligibleStatuses, VISIT_DURATION_MINUTES_SQL } from './vcpVisitDuration'

export type VcpPlannerUsedProviderHoursParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationId?: number
}

export type VcpPlannerUsedProviderHoursActuals = {
  /** Sum of qualifying visit durations in the window, whole hours. */
  usedProviderHoursActual: number | null
}

export type UsedProviderHoursLocationRow = {
  locationId: number
  totalMinutes: number
}

export function computeUsedProviderHoursActual(
  totalMinutes: number,
): VcpPlannerUsedProviderHoursActuals {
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

/** Location-grained used minutes (incl. unattributed). Practice = SUM over locations. */
export async function queryUsedProviderMinutesByLocation(
  dataSource: DataSource,
  params: VcpPlannerUsedProviderHoursParams,
): Promise<UsedProviderHoursLocationRow[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const eligibleStatuses = sqlVisitTimeEligibleStatuses()
  const rows = await dataSource.query<
    Array<{ locationId: string | number | null; totalMinutes: string | number | null }>
  >(
    `
    SELECT ${attributedLocationSql('visit.location_id')} AS locationId,
      COALESCE(SUM(${VISIT_DURATION_MINUTES_SQL}), 0) AS totalMinutes
    FROM cdr_visit visit
    LEFT JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
      AND apt.org_id = visit.org_id
      AND apt.deactivated_at IS NULL
    WHERE visit.org_id IN (?)
      AND visit.deactivated_at IS NULL
      AND visit.provider_ehr_user_id IS NOT NULL
      AND visit.status IN (${eligibleStatuses})
      AND ${VISIT_ANCHOR_SQL} IS NOT NULL
      AND ${VISIT_ANCHOR_SQL} >= ?
      AND ${VISIT_ANCHOR_SQL} < ?
      AND ${VISIT_DURATION_MINUTES_SQL} IS NOT NULL
      AND ${VISIT_DURATION_MINUTES_SQL} > 0
    GROUP BY ${attributedLocationSql('visit.location_id')}
    `,
    [params.orgIds, params.window.startInclusive, params.window.endExclusive],
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    totalMinutes: Number(row.totalMinutes ?? 0) || 0,
  }))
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
  const byLocation = await queryUsedProviderMinutesByLocation(dataSource, params)
  const scoped =
    params.locationId != null
      ? byLocation.filter((row) => row.locationId === params.locationId)
      : byLocation
  const totalMinutes = scoped.reduce((sum, row) => sum + row.totalMinutes, 0)
  return computeUsedProviderHoursActual(totalMinutes)
}
