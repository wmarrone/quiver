import type { DataSource } from 'typeorm'
import type { VcpPatientCohortMonthlySnapshot } from '@quiver/types'
import type { CohortMember } from './vcpPatientCohortQueries'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'
import {
  patientIdsInRepurchaseCohortForEvents,
  patientIdsWithPriorHearingTest,
  queryScheduledCompletedHearingTestEventsForMonth,
  queryScheduledHearingTestEventsForMonth,
} from './vcpHearingTestEvents'

export type ScheduledOpportunityMonthMembership = {
  newPatientMembers: CohortMember[]
  repurchaseMembers: CohortMember[]
}

export async function queryScheduledOpportunityMembershipForMonth(
  dataSource: DataSource,
  orgIds: readonly number[],
  year: number,
  monthIndex0: number,
): Promise<ScheduledOpportunityMonthMembership> {
  if (orgIds.length === 0) {
    return { newPatientMembers: [], repurchaseMembers: [] }
  }

  const monthStart = new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0))
  const monthEndExclusive = new Date(Date.UTC(year, monthIndex0 + 1, 1, 0, 0, 0, 0))

  const [events, priorPatientIds] = await Promise.all([
    queryScheduledHearingTestEventsForMonth(dataSource, { orgIds, monthStart, monthEndExclusive }),
    patientIdsWithPriorHearingTest(dataSource, orgIds, monthStart),
  ])

  const newPatientMembers = events
    .filter((event) => !priorPatientIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))

  const repurchaseEvents = events
    .filter((event) => priorPatientIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))
  const repurchaseIds = await patientIdsInRepurchaseCohortForEvents(
    dataSource,
    orgIds,
    repurchaseEvents,
  )
  const repurchaseMembers = repurchaseEvents
    .filter((event) => repurchaseIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))

  return { newPatientMembers, repurchaseMembers }
}

export async function queryScheduledCompletedOpportunityMembershipForMonth(
  dataSource: DataSource,
  orgIds: readonly number[],
  year: number,
  monthIndex0: number,
): Promise<ScheduledOpportunityMonthMembership> {
  if (orgIds.length === 0) {
    return { newPatientMembers: [], repurchaseMembers: [] }
  }

  const monthStart = new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0))
  const monthEndExclusive = new Date(Date.UTC(year, monthIndex0 + 1, 1, 0, 0, 0, 0))

  const [events, priorPatientIds] = await Promise.all([
    queryScheduledCompletedHearingTestEventsForMonth(dataSource, {
      orgIds,
      monthStart,
      monthEndExclusive,
    }),
    patientIdsWithPriorHearingTest(dataSource, orgIds, monthStart),
  ])

  const newPatientMembers = events
    .filter((event) => !priorPatientIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))

  const repurchaseEvents = events
    .filter((event) => priorPatientIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))
  const repurchaseIds = await patientIdsInRepurchaseCohortForEvents(
    dataSource,
    orgIds,
    repurchaseEvents,
  )
  const repurchaseMembers = repurchaseEvents
    .filter((event) => repurchaseIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))

  return { newPatientMembers, repurchaseMembers }
}

export type PatientOpportunityWindowActuals = {
  patientOppScheduledCount: number
  patientOppScheduledMonthlySeries: VcpPatientCohortMonthlySnapshot[]
  patientOppScheduledCompletedCount: number
  patientOppScheduledCompletedMonthlySeries: VcpPatientCohortMonthlySnapshot[]
}

function countMembersAtLocations(
  membership: ScheduledOpportunityMonthMembership,
  locationIds: number[] | undefined,
): number {
  const members = [...membership.newPatientMembers, ...membership.repurchaseMembers]
  const idSet = locationIds != null ? new Set(locationIds) : null
  if (idSet == null) return members.length
  return members.filter((m) => idSet.has(m.locationId)).length
}

export async function queryScheduledOpportunityCountsForWindow(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
  locationIds?: number[],
): Promise<PatientOpportunityWindowActuals> {
  const months = eachMonthInWindow(window)
  const emptySeries = months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return { periodStart, periodEnd, count: 0 }
  })

  if (orgIds.length === 0) {
    return {
      patientOppScheduledCount: 0,
      patientOppScheduledMonthlySeries: emptySeries,
      patientOppScheduledCompletedCount: 0,
      patientOppScheduledCompletedMonthlySeries: emptySeries,
    }
  }

  let patientOppScheduledCount = 0
  let patientOppScheduledCompletedCount = 0
  const patientOppScheduledMonthlySeries: VcpPatientCohortMonthlySnapshot[] = []
  const patientOppScheduledCompletedMonthlySeries: VcpPatientCohortMonthlySnapshot[] = []

  for (const { year, month } of months) {
    const [membership, completedMembership] = await Promise.all([
      queryScheduledOpportunityMembershipForMonth(dataSource, orgIds, year, month),
      queryScheduledCompletedOpportunityMembershipForMonth(dataSource, orgIds, year, month),
    ])
    const monthCount = countMembersAtLocations(membership, locationIds)
    const completedMonthCount = countMembersAtLocations(completedMembership, locationIds)
    patientOppScheduledCount += monthCount
    patientOppScheduledCompletedCount += completedMonthCount
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    patientOppScheduledMonthlySeries.push({ periodStart, periodEnd, count: monthCount })
    patientOppScheduledCompletedMonthlySeries.push({
      periodStart,
      periodEnd,
      count: completedMonthCount,
    })
  }

  return {
    patientOppScheduledCount,
    patientOppScheduledMonthlySeries,
    patientOppScheduledCompletedCount,
    patientOppScheduledCompletedMonthlySeries,
  }
}

type OpportunityCountRow = {
  year: number
  month: number
  count: string | number
}

type OpportunityLocationCountRow = OpportunityCountRow & {
  locationId: number | string
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

export type PatientOpportunityCountActuals = {
  patientOpportunityCount: number
  patientOpportunityMonthlySeries: VcpPatientCohortMonthlySnapshot[]
}

export type PatientOpportunityLocationMonthCount = {
  year: number
  month: number
  locationId: number
  count: number
}

export async function queryOpportunityCountsFromMembership(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
  locationIds?: number[],
): Promise<PatientOpportunityCountActuals> {
  const months = eachMonthInWindow(window)
  const emptySeries = months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return { periodStart, periodEnd, count: 0 }
  })

  if (orgIds.length === 0) {
    return {
      patientOpportunityCount: 0,
      patientOpportunityMonthlySeries: emptySeries,
    }
  }

  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  const binds: unknown[] = [orgIds, ...monthParams]
  if (locationIds != null) {
    binds.push(locationIds)
  }
  const rows = await dataSource.query<OpportunityCountRow[]>(
    `
    SELECT year, month, COUNT(DISTINCT patient_id) AS count
    FROM rpt_org_monthly_cohort_member
    WHERE org_id IN (?)
      AND (${buildMonthFilterClause(months.length)})
      ${locationClause}
    GROUP BY year, month
    `,
    binds,
  )

  const countByKey = new Map<string, number>()
  for (const row of rows) {
    countByKey.set(`${row.year}-${row.month}`, Number(row.count))
  }

  let patientOpportunityCount = 0
  const patientOpportunityMonthlySeries: VcpPatientCohortMonthlySnapshot[] = []

  for (const { year, month } of months) {
    const calendarMonth = month + 1
    const monthCount = countByKey.get(`${year}-${calendarMonth}`) ?? 0
    patientOpportunityCount += monthCount
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    patientOpportunityMonthlySeries.push({ periodStart, periodEnd, count: monthCount })
  }

  return { patientOpportunityCount, patientOpportunityMonthlySeries }
}

/** Per (location, month) opportunity counts for snapshot gather. */
export async function queryOpportunityCountsByLocationMonth(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
): Promise<PatientOpportunityLocationMonthCount[]> {
  const months = eachMonthInWindow(window)
  if (orgIds.length === 0 || months.length === 0) return []

  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const rows = await dataSource.query<OpportunityLocationCountRow[]>(
    `
    SELECT year, month, location_id AS locationId, COUNT(DISTINCT patient_id) AS count
    FROM rpt_org_monthly_cohort_member
    WHERE org_id IN (?)
      AND (${buildMonthFilterClause(months.length)})
    GROUP BY year, month, location_id
    `,
    [orgIds, ...monthParams],
  )

  return rows.map((row) => ({
    year: Number(row.year),
    month: Number(row.month),
    locationId: Number(row.locationId) || 0,
    count: Math.round(Number(row.count)) || 0,
  }))
}

export type PatientOpportunityLocationWindowCounts = {
  locationId: number
  scheduledCount: number
  scheduledCompletedCount: number
  scheduledSeries: number[]
  scheduledCompletedSeries: number[]
}

/** Per-location scheduled opportunity counts for snapshot gather. */
export async function queryScheduledOpportunityCountsByLocation(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
): Promise<PatientOpportunityLocationWindowCounts[]> {
  const months = eachMonthInWindow(window)
  if (orgIds.length === 0) return []

  const byLocation = new Map<number, PatientOpportunityLocationWindowCounts>()
  const ensure = (locationId: number): PatientOpportunityLocationWindowCounts => {
    let cell = byLocation.get(locationId)
    if (cell == null) {
      cell = {
        locationId,
        scheduledCount: 0,
        scheduledCompletedCount: 0,
        scheduledSeries: Array.from({ length: months.length }, () => 0),
        scheduledCompletedSeries: Array.from({ length: months.length }, () => 0),
      }
      byLocation.set(locationId, cell)
    }
    return cell
  }

  for (let i = 0; i < months.length; i++) {
    const { year, month } = months[i]!
    const [membership, completedMembership] = await Promise.all([
      queryScheduledOpportunityMembershipForMonth(dataSource, orgIds, year, month),
      queryScheduledCompletedOpportunityMembershipForMonth(dataSource, orgIds, year, month),
    ])
    for (const member of [...membership.newPatientMembers, ...membership.repurchaseMembers]) {
      const cell = ensure(member.locationId)
      cell.scheduledCount += 1
      cell.scheduledSeries[i]! += 1
    }
    for (const member of [
      ...completedMembership.newPatientMembers,
      ...completedMembership.repurchaseMembers,
    ]) {
      const cell = ensure(member.locationId)
      cell.scheduledCompletedCount += 1
      cell.scheduledCompletedSeries[i]! += 1
    }
  }

  return [...byLocation.values()]
}
