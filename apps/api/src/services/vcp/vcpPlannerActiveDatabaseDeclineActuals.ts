import type { DataSource } from 'typeorm'
import type { VcpActiveDatabaseDeclineMonthlySnapshot } from '@quiver/types'
import { CdrVisit } from '../../entities/CdrVisit'
import {
  ACTIVE_DATABASE_VISIT_STATUSES,
  queryActiveDatabaseCountForMonth,
  type VcpPlannerActiveDatabaseParams,
} from './vcpPlannerActiveDatabaseActuals'
import {
  activeDatabaseLookbackRange,
  eachMonthInWindow,
  utcMonthPeriodDates,
  type UtcMonth,
} from './vcpTrailingWindow'

const VISIT_ANCHOR_SQL = 'COALESCE(visit.scheduledAt, visit.startedAt)'

export type MonthTransitionParams = {
  orgIds: number[]
  priorYear: number
  priorMonth: number
  currentYear: number
  currentMonth: number
}

export type VcpPlannerActiveDatabaseDeclineActuals = {
  activeDatabaseDeclineRateActual: number | null
  activeDatabaseDeclineMonthlySeries: VcpActiveDatabaseDeclineMonthlySnapshot[]
}

export function priorUtcMonth(year: number, month: number): UtcMonth {
  if (month === 0) {
    return { year: year - 1, month: 11 }
  }
  return { year, month: month - 1 }
}

export function computeDeclineRatePercent(
  fellOutCount: number,
  priorActiveCount: number,
): number | null {
  if (priorActiveCount === 0) {
    return null
  }
  return Math.round((fellOutCount / priorActiveCount) * 1000) / 10
}

export function averageDeclineRatePercent(
  series: readonly Pick<VcpActiveDatabaseDeclineMonthlySnapshot, 'declineRatePercent'>[],
): number | null {
  const rates = series
    .map((point) => point.declineRatePercent)
    .filter((rate): rate is number => rate != null)
  if (rates.length === 0) {
    return null
  }
  const sum = rates.reduce((total, rate) => total + rate, 0)
  return Math.round((sum / rates.length) * 10) / 10
}

export async function queryFellOutCountForMonthTransition(
  dataSource: DataSource,
  params: MonthTransitionParams,
): Promise<number> {
  const priorRange = activeDatabaseLookbackRange(params.priorYear, params.priorMonth)
  const currentRange = activeDatabaseLookbackRange(params.currentYear, params.currentMonth)
  const statuses = [...ACTIVE_DATABASE_VISIT_STATUSES]

  const currentActiveCondition = `EXISTS (
    SELECT 1 FROM cdr_visit current_visit
    WHERE current_visit.org_id IN (:...orgIds)
      AND current_visit.patient_id = visit.patient_id
      AND current_visit.deactivated_at IS NULL
      AND current_visit.status IN (:...statuses)
      AND COALESCE(current_visit.scheduled_at, current_visit.started_at) IS NOT NULL
      AND COALESCE(current_visit.scheduled_at, current_visit.started_at) >= :currentLookbackStart
      AND COALESCE(current_visit.scheduled_at, current_visit.started_at) < :currentLookbackEndExclusive
  )`

  const raw = await dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('visit')
    .select('COUNT(DISTINCT visit.patientId)', 'fellOutCount')
    .where('visit.orgId IN (:...orgIds)', { orgIds: params.orgIds })
    .andWhere('visit.deactivatedAt IS NULL')
    .andWhere('visit.status IN (:...statuses)', { statuses })
    .andWhere(`${VISIT_ANCHOR_SQL} IS NOT NULL`)
    .andWhere(`${VISIT_ANCHOR_SQL} >= :priorLookbackStart`, {
      priorLookbackStart: priorRange.lookbackStart,
    })
    .andWhere(`${VISIT_ANCHOR_SQL} < :priorLookbackEndExclusive`, {
      priorLookbackEndExclusive: priorRange.lookbackEndExclusive,
    })
    .andWhere(`NOT ${currentActiveCondition}`, {
      orgIds: params.orgIds,
      statuses,
      currentLookbackStart: currentRange.lookbackStart,
      currentLookbackEndExclusive: currentRange.lookbackEndExclusive,
    })
    .getRawOne<{ fellOutCount: string | number | null }>()

  return parseInt(String(raw?.fellOutCount ?? 0), 10) || 0
}

export async function queryActiveDatabaseDeclineForMonth(
  dataSource: DataSource,
  params: MonthTransitionParams & { year: number; month: number },
): Promise<VcpActiveDatabaseDeclineMonthlySnapshot> {
  const { year, month, orgIds, priorYear, priorMonth, currentYear, currentMonth } = params
  const [fellOutCount, priorActiveCount] = await Promise.all([
    queryFellOutCountForMonthTransition(dataSource, {
      orgIds,
      priorYear,
      priorMonth,
      currentYear,
      currentMonth,
    }),
    queryActiveDatabaseCountForMonth(dataSource, { orgIds, year: priorYear, month: priorMonth }),
  ])
  const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)

  return {
    periodStart,
    periodEnd,
    fellOutCount,
    priorActiveCount,
    declineRatePercent: computeDeclineRatePercent(fellOutCount, priorActiveCount),
  }
}

export async function queryActiveDatabaseDeclineMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpActiveDatabaseDeclineMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)

  return Promise.all(
    months.map(async ({ year, month }) => {
      const prior = priorUtcMonth(year, month)
      return queryActiveDatabaseDeclineForMonth(dataSource, {
        orgIds: params.orgIds,
        year,
        month,
        priorYear: prior.year,
        priorMonth: prior.month,
        currentYear: year,
        currentMonth: month,
      })
    }),
  )
}

export async function queryVcpPlannerActiveDatabaseDeclineActuals(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpPlannerActiveDatabaseDeclineActuals> {
  const activeDatabaseDeclineMonthlySeries = await queryActiveDatabaseDeclineMonthlySeries(
    dataSource,
    params,
  )

  return {
    activeDatabaseDeclineMonthlySeries,
    activeDatabaseDeclineRateActual: averageDeclineRatePercent(activeDatabaseDeclineMonthlySeries),
  }
}
