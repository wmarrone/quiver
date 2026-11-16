import type { DataSource } from 'typeorm'
import type { VcpPatientCohortMonthlySnapshot } from '@quiver/types'
import type { RptOrgMonthlyCohortType } from '../../entities/RptOrgMonthlyCohortMember'
import {
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'
import {
  patientIdsInRepurchaseCohortForEvents,
  patientIdsWithPriorHearingTest,
  queryHearingTestEventsForMonth,
} from './vcpHearingTestEvents'

export type CohortMember = {
  patientId: number
  /** Calendar date YYYY-MM-DD of the earliest qualifying event. */
  testDate: string
  /** Location of the earliest qualifying event (null → 0 / unattributed). */
  locationId: number
}

export type PatientCohortMonthMembership = {
  newPatientMembers: CohortMember[]
  repurchaseMembers: CohortMember[]
}

export async function queryPatientCohortMembershipForMonth(
  dataSource: DataSource,
  orgIds: readonly number[],
  year: number,
  monthIndex0: number,
): Promise<PatientCohortMonthMembership> {
  if (orgIds.length === 0) {
    return { newPatientMembers: [], repurchaseMembers: [] }
  }

  const monthStart = new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0))
  const monthEndExclusive = new Date(Date.UTC(year, monthIndex0 + 1, 1, 0, 0, 0, 0))

  const [events, priorPatientIds] = await Promise.all([
    queryHearingTestEventsForMonth(dataSource, { orgIds, monthStart, monthEndExclusive }),
    patientIdsWithPriorHearingTest(dataSource, orgIds, monthStart),
  ])

  const newPatientMembers = events
    .filter((event) => !priorPatientIds.has(event.patientId))
    .map((event) => ({
      patientId: event.patientId,
      testDate: event.testDate,
      locationId: event.locationId,
    }))

  const repurchaseEvents = events.filter((event) => priorPatientIds.has(event.patientId))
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

export type PatientCohortWindowActuals = {
  newPatientCount: number
  repurchaseOppCount: number
  newPatientCohortMonthlySeries: VcpPatientCohortMonthlySnapshot[]
  repurchaseCohortMonthlySeries: VcpPatientCohortMonthlySnapshot[]
}

type CohortCountRow = {
  year: number
  month: number
  cohortType: RptOrgMonthlyCohortType
  count: string | number
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

export async function queryCohortCountsFromMembership(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
  locationIds?: number[],
): Promise<PatientCohortWindowActuals> {
  const months = eachMonthInWindow(window)
  const emptySeries = months.map(({ year, month }) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return { periodStart, periodEnd, count: 0 }
  })

  if (orgIds.length === 0) {
    return {
      newPatientCount: 0,
      repurchaseOppCount: 0,
      newPatientCohortMonthlySeries: emptySeries,
      repurchaseCohortMonthlySeries: emptySeries,
    }
  }

  const monthParams = months.flatMap(({ year, month }) => [year, month + 1])
  const locationClause = locationIds != null ? 'AND location_id IN (?)' : ''
  const binds: unknown[] = [orgIds, ...monthParams]
  if (locationIds != null) {
    binds.push(locationIds)
  }

  const rows = await dataSource.query<CohortCountRow[]>(
    `
    SELECT year, month, cohort_type AS cohortType, COUNT(DISTINCT patient_id) AS count
    FROM rpt_org_monthly_cohort_member
    WHERE org_id IN (?)
      AND (${buildMonthFilterClause(months.length)})
      ${locationClause}
    GROUP BY year, month, cohort_type
    `,
    binds,
  )

  const countByKey = new Map<string, number>()
  for (const row of rows) {
    countByKey.set(`${row.year}-${row.month}-${row.cohortType}`, Number(row.count))
  }

  let newPatientCount = 0
  let repurchaseOppCount = 0
  const newPatientCohortMonthlySeries: VcpPatientCohortMonthlySnapshot[] = []
  const repurchaseCohortMonthlySeries: VcpPatientCohortMonthlySnapshot[] = []

  for (const { year, month } of months) {
    const calendarMonth = month + 1
    const newCount = countByKey.get(`${year}-${calendarMonth}-new_patient`) ?? 0
    const repurchaseCount = countByKey.get(`${year}-${calendarMonth}-repurchase`) ?? 0
    newPatientCount += newCount
    repurchaseOppCount += repurchaseCount
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    newPatientCohortMonthlySeries.push({ periodStart, periodEnd, count: newCount })
    repurchaseCohortMonthlySeries.push({ periodStart, periodEnd, count: repurchaseCount })
  }

  return {
    newPatientCount,
    repurchaseOppCount,
    newPatientCohortMonthlySeries,
    repurchaseCohortMonthlySeries,
  }
}
