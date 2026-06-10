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
    .map((event) => ({ patientId: event.patientId, testAt: event.scheduledAt }))

  const repurchaseEvents = events
    .filter((event) => priorPatientIds.has(event.patientId))
    .map((event) => ({ patientId: event.patientId, testAt: event.scheduledAt }))
  const repurchaseIds = await patientIdsInRepurchaseCohortForEvents(
    dataSource,
    orgIds,
    repurchaseEvents,
  )
  const repurchaseMembers = repurchaseEvents
    .filter((event) => repurchaseIds.has(event.patientId))
    .map((event) => ({ patientId: event.patientId, testAt: event.testAt }))

  return { newPatientMembers, repurchaseMembers }
}

export type PatientOpportunityWindowActuals = {
  patientOppScheduledCount: number
  patientOppScheduledMonthlySeries: VcpPatientCohortMonthlySnapshot[]
}

export async function queryScheduledOpportunityCountsForWindow(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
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
    }
  }

  let patientOppScheduledCount = 0
  const patientOppScheduledMonthlySeries: VcpPatientCohortMonthlySnapshot[] = []

  for (const { year, month } of months) {
    const membership = await queryScheduledOpportunityMembershipForMonth(
      dataSource,
      orgIds,
      year,
      month,
    )
    const monthCount = membership.newPatientMembers.length + membership.repurchaseMembers.length
    patientOppScheduledCount += monthCount
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    patientOppScheduledMonthlySeries.push({ periodStart, periodEnd, count: monthCount })
  }

  return { patientOppScheduledCount, patientOppScheduledMonthlySeries }
}

type OpportunityCountRow = {
  year: number
  month: number
  count: string | number
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

export type PatientOpportunityCountActuals = {
  patientOpportunityCount: number
  patientOpportunityMonthlySeries: VcpPatientCohortMonthlySnapshot[]
}

export async function queryOpportunityCountsFromMembership(
  dataSource: DataSource,
  orgIds: readonly number[],
  window: TrailingMonthWindow,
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
  const rows = await dataSource.query<OpportunityCountRow[]>(
    `
    SELECT year, month, COUNT(DISTINCT patient_id) AS count
    FROM rpt_org_monthly_cohort_member
    WHERE org_id IN (?)
      AND (${buildMonthFilterClause(months.length)})
    GROUP BY year, month
    `,
    [orgIds, ...monthParams],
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
