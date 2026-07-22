import type { DataSource } from 'typeorm'
import type { VcpActiveDatabaseMonthlySnapshot } from '@quiver/types'
import { CdrVisit } from '../../entities/CdrVisit'
import {
  activeDatabaseLookbackRange,
  eachMonthInWindow,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

export const ACTIVE_DATABASE_VISIT_STATUSES = ['completed', 'arrived', 'ready'] as const

/**
 * Sargable rewrite of COALESCE(scheduled_at, started_at) in [start, endExclusive).
 * Prefer scheduled_at when present; otherwise started_at. Lets MySQL use
 * IX_cdr_visit_org_scheduled_active / IX_cdr_visit_org_started_active.
 */
export function visitAnchorInRangeSql(
  alias: string,
  startParam: string,
  endParam: string,
  /** When true, emit snake_case column names (raw SQL). */
  snakeCase = false,
): string {
  const scheduled = snakeCase ? `${alias}.scheduled_at` : `${alias}.scheduledAt`
  const started = snakeCase ? `${alias}.started_at` : `${alias}.startedAt`
  return `((${scheduled} >= :${startParam} AND ${scheduled} < :${endParam}) OR (${scheduled} IS NULL AND ${started} >= :${startParam} AND ${started} < :${endParam}))`
}

export function visitAnchorPresentSql(alias: string, snakeCase = false): string {
  const scheduled = snakeCase ? `${alias}.scheduled_at` : `${alias}.scheduledAt`
  const started = snakeCase ? `${alias}.started_at` : `${alias}.startedAt`
  return `(${scheduled} IS NOT NULL OR ${started} IS NOT NULL)`
}

export type ActiveDatabaseSnapshotParams = {
  orgIds: number[]
  lookbackStart: Date
  lookbackEndExclusive: Date
}

export type ActiveDatabaseMonthParams = {
  orgIds: number[]
  year: number
  month: number
}

export type VcpPlannerActiveDatabaseParams = {
  orgIds: number[]
  window: TrailingMonthWindow
}

export type VcpPlannerActiveDatabaseActuals = {
  activeDatabaseCountActual: number
  activeDatabaseMonthlySeries: VcpActiveDatabaseMonthlySnapshot[]
}

export async function queryActiveDatabaseCountForSnapshot(
  dataSource: DataSource,
  params: ActiveDatabaseSnapshotParams,
): Promise<number> {
  const raw = await dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('visit')
    .select('COUNT(DISTINCT visit.patientId)', 'activeCount')
    .where('visit.orgId IN (:...orgIds)', { orgIds: params.orgIds })
    .andWhere('visit.deactivatedAt IS NULL')
    .andWhere('visit.status IN (:...statuses)', {
      statuses: [...ACTIVE_DATABASE_VISIT_STATUSES],
    })
    .andWhere(visitAnchorPresentSql('visit'))
    .andWhere(visitAnchorInRangeSql('visit', 'lookbackStart', 'lookbackEndExclusive'), {
      lookbackStart: params.lookbackStart,
      lookbackEndExclusive: params.lookbackEndExclusive,
    })
    .getRawOne<{ activeCount: string | number | null }>()

  return parseInt(String(raw?.activeCount ?? 0), 10) || 0
}

export async function queryActiveDatabaseCountForMonth(
  dataSource: DataSource,
  params: ActiveDatabaseMonthParams,
): Promise<number> {
  const { lookbackStart, lookbackEndExclusive } = activeDatabaseLookbackRange(
    params.year,
    params.month,
  )
  return queryActiveDatabaseCountForSnapshot(dataSource, {
    orgIds: params.orgIds,
    lookbackStart,
    lookbackEndExclusive,
  })
}

export async function queryActiveDatabaseMonthlySeries(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpActiveDatabaseMonthlySnapshot[]> {
  const months = eachMonthInWindow(params.window)
  const counts = await Promise.all(
    months.map(({ year, month }) =>
      queryActiveDatabaseCountForMonth(dataSource, { orgIds: params.orgIds, year, month }),
    ),
  )

  return months.map(({ year, month }, index) => {
    const { periodStart, periodEnd } = utcMonthPeriodDates(year, month)
    return {
      periodStart,
      periodEnd,
      count: counts[index] ?? 0,
    }
  })
}

export async function queryVcpPlannerActiveDatabaseActuals(
  dataSource: DataSource,
  params: VcpPlannerActiveDatabaseParams,
): Promise<VcpPlannerActiveDatabaseActuals> {
  const activeDatabaseMonthlySeries = await queryActiveDatabaseMonthlySeries(dataSource, params)
  const activeDatabaseCountActual = activeDatabaseMonthlySeries.at(-1)?.count ?? 0

  return {
    activeDatabaseMonthlySeries,
    activeDatabaseCountActual,
  }
}
