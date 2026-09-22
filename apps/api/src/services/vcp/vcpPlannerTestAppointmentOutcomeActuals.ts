import type { DataSource } from 'typeorm'
import { QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS } from '@quiver/types'
import { attributedLocationSql, UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  HEARING_TEST_VISIT_STATUSES,
  SCHEDULED_HEARING_TEST_VISIT_STATUSES,
  VISIT_ANCHOR_DATE_SQL,
} from './vcpHearingTestEvents'
import type { TrailingMonthWindow } from './vcpTrailingWindow'

/**
 * Statuses included in the scheduled count: on-schedule hearing-test visits plus canceled.
 * Internal consistency: scheduled = kept + noShow + canceled + pending,
 * where pending = confirmed + unconfirmed (still booked, not yet terminal).
 */
export const SCHEDULED_WITH_CANCELED_HEARING_TEST_VISIT_STATUSES = [
  ...SCHEDULED_HEARING_TEST_VISIT_STATUSES,
  'canceled',
] as const

export type VcpPlannerTestAppointmentOutcomeParams = {
  orgIds: number[]
  window: TrailingMonthWindow
  locationIds?: number[]
}

export type VcpPlannerTestAppointmentOutcomeActuals = {
  testApptScheduledCountActual: number | null
  testApptKeptCountActual: number | null
  testApptNoShowCountActual: number | null
  testApptCanceledCountActual: number | null
}

export type TestAppointmentOutcomeLocationCount = {
  locationId: number
  scheduledCount: number
  keptCount: number
  noShowCount: number
  canceledCount: number
}

type OutcomeLocationSqlRow = {
  locationId: string | number | null
  scheduledCount: string | number | null
  keptCount: string | number | null
  noShowCount: string | number | null
  canceledCount: string | number | null
}

function parseCount(value: string | number | null | undefined): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

const emptyActuals = (): VcpPlannerTestAppointmentOutcomeActuals => ({
  testApptScheduledCountActual: null,
  testApptKeptCountActual: null,
  testApptNoShowCountActual: null,
  testApptCanceledCountActual: null,
})

/**
 * Per-location hearing-test appointment outcome counts for snapshot gather
 * (practice = sum of locations, incl. unattributed sentinel 0).
 * Counts appointments (visit rows), not distinct patients. No cohort filter.
 */
export async function queryTestAppointmentOutcomeCountsByLocation(
  dataSource: DataSource,
  params: { orgIds: number[]; window: TrailingMonthWindow },
): Promise<TestAppointmentOutcomeLocationCount[]> {
  if (params.orgIds.length === 0) {
    return []
  }

  const hearingTestKeys = [...QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS]
  const scheduledStatuses = [...SCHEDULED_WITH_CANCELED_HEARING_TEST_VISIT_STATUSES]
  const keptStatuses = [...HEARING_TEST_VISIT_STATUSES]

  const rows = await dataSource.query<OutcomeLocationSqlRow[]>(
    `
    SELECT ${attributedLocationSql('visit.location_id')} AS locationId,
      COUNT(*) AS scheduledCount,
      COUNT(CASE WHEN visit.status IN (?) THEN 1 END) AS keptCount,
      COUNT(CASE WHEN visit.status = 'no_show' THEN 1 END) AS noShowCount,
      COUNT(CASE WHEN visit.status = 'canceled' THEN 1 END) AS canceledCount
    FROM cdr_visit visit
    INNER JOIN cdr_appointment_type apt ON apt.id = visit.appointment_type_id
      AND apt.org_id = visit.org_id
      AND apt.deactivated_at IS NULL
      AND apt.quiver_appointment_type_key IN (?)
    WHERE visit.org_id IN (?)
      AND visit.deactivated_at IS NULL
      AND visit.status IN (?)
      AND ${VISIT_ANCHOR_DATE_SQL} IS NOT NULL
      AND ${VISIT_ANCHOR_DATE_SQL} >= ?
      AND ${VISIT_ANCHOR_DATE_SQL} < ?
    GROUP BY ${attributedLocationSql('visit.location_id')}
    `,
    [
      keptStatuses,
      hearingTestKeys,
      params.orgIds,
      scheduledStatuses,
      params.window.startDateInclusive,
      params.window.endDateExclusive,
    ],
  )

  return rows.map((row) => ({
    locationId: Number(row.locationId) || UNATTRIBUTED_LOCATION_ID,
    scheduledCount: parseCount(row.scheduledCount),
    keptCount: parseCount(row.keptCount),
    noShowCount: parseCount(row.noShowCount),
    canceledCount: parseCount(row.canceledCount),
  }))
}

/**
 * Hearing-test appointment outcome actuals for the trailing window.
 * Windowed on visit_anchor_at (rides IX_cdr_visit_org_anchor_active).
 */
export async function queryVcpPlannerTestAppointmentOutcomeActuals(
  dataSource: DataSource,
  params: VcpPlannerTestAppointmentOutcomeParams,
): Promise<VcpPlannerTestAppointmentOutcomeActuals> {
  if (params.orgIds.length === 0) {
    return emptyActuals()
  }

  const byLocation = await queryTestAppointmentOutcomeCountsByLocation(dataSource, {
    orgIds: params.orgIds,
    window: params.window,
  })
  const idSet = params.locationIds != null ? new Set(params.locationIds) : null
  const scoped = byLocation.filter((row) => idSet == null || idSet.has(row.locationId))

  return {
    testApptScheduledCountActual: scoped.reduce((sum, row) => sum + row.scheduledCount, 0),
    testApptKeptCountActual: scoped.reduce((sum, row) => sum + row.keptCount, 0),
    testApptNoShowCountActual: scoped.reduce((sum, row) => sum + row.noShowCount, 0),
    testApptCanceledCountActual: scoped.reduce((sum, row) => sum + row.canceledCount, 0),
  }
}
