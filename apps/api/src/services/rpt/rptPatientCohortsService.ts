import type { DataSource } from 'typeorm'
import type {
  RptPatientCohortMonthStatus,
  RptPatientCohortRebuildRangeResponse,
  RptPatientCohortStatusResponse,
} from '@quiver/types'
import type { RptOrgMonthlyCohortType } from '../../entities/RptOrgMonthlyCohortMember'
import { queryEarliestHearingTestAt } from '../vcp/vcpHearingTestEvents'
import { LostOrgIngestLeaseError } from '../cdr/orgIngestLease'
import { CohortFenceLostError } from './cohortRecomputeLock'
import { materializeOrgMonth } from '../vcp/vcpPlannerPatientCohortFacts'
import {
  calendarMonthToIsoMonth,
  enumerateCalendarMonths,
  parseCalendarMonth,
  type CalendarMonth,
} from './rptProviderHoursService'

type CohortCountRow = {
  year: number
  month: number
  cohortType: RptOrgMonthlyCohortType
  count: string | number
}

function buildMonthFilterClause(monthCount: number): string {
  return Array.from({ length: monthCount }, () => '(year = ? AND month = ?)').join(' OR ')
}

function compareCalendarMonths(a: CalendarMonth, b: CalendarMonth): number {
  if (a.year !== b.year) {
    return a.year - b.year
  }
  return a.month - b.month
}

function calendarMonthFromUtcDate(date: Date): CalendarMonth {
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 }
}

function currentUtcCalendarMonth(asOf = new Date()): CalendarMonth {
  return calendarMonthFromUtcDate(asOf)
}

export type CohortMonthWriteCounts = {
  monthsVisited: number
  rowsDeleted: number
  rowsInserted: number
}

export type CohortMonthWriteOptions = {
  throwIfLostLease?: () => void
  fence?: { holder: string }
}

/** Partial counts from months that committed before the walk stopped. */
export class CohortMonthsStoppedError extends Error {
  readonly counts: CohortMonthWriteCounts
  readonly lease: LostOrgIngestLeaseError | null

  constructor(counts: CohortMonthWriteCounts, lease: LostOrgIngestLeaseError | null) {
    super(lease != null ? 'lost_lease' : 'cohort_lock_lost')
    this.name = 'CohortMonthsStoppedError'
    this.counts = counts
    this.lease = lease
  }
}

export class RptPatientCohortsService {
  constructor(private readonly dataSource: DataSource) {}

  async resolveOrgCohortRebuildRange(
    orgId: number,
    asOf = new Date(),
  ): Promise<RptPatientCohortRebuildRangeResponse> {
    const to = currentUtcCalendarMonth(asOf)
    const earliestTestAt = await queryEarliestHearingTestAt(this.dataSource, [orgId])
    if (earliestTestAt == null) {
      return {
        from: calendarMonthToIsoMonth(to),
        to: calendarMonthToIsoMonth(to),
        earliestDataMonth: null,
      }
    }

    const from = calendarMonthFromUtcDate(earliestTestAt)
    return {
      from: calendarMonthToIsoMonth(from),
      to: calendarMonthToIsoMonth(to),
      earliestDataMonth: calendarMonthToIsoMonth(from),
    }
  }

  async resolveRecomputeMonths(
    orgId: number,
    params: { from?: CalendarMonth; to?: CalendarMonth },
    asOf = new Date(),
  ): Promise<{ from: CalendarMonth; to: CalendarMonth }> {
    const resolved = await this.resolveOrgCohortRebuildRange(orgId, asOf)
    const defaultFrom = parseCalendarMonth(resolved.from)
    const defaultTo = parseCalendarMonth(resolved.to)
    if (defaultFrom == null || defaultTo == null) {
      throw new Error('Failed to resolve cohort rebuild range')
    }

    const from = params.from ?? defaultFrom
    const to = params.to ?? defaultTo
    return { from, to }
  }

  async ensureOrgMonths(orgId: number, months: readonly CalendarMonth[]): Promise<void> {
    for (const { year, month } of months) {
      await materializeOrgMonth(this.dataSource, orgId, year, month)
    }
  }

  /**
   * Recompute location-attributed cohort membership for each month in [from, to].
   * After migrating `location_id` onto rpt_org_monthly_cohort_member, run this once
   * per org across its full data range (off-peak) so historical rows leave the
   * unattributed sentinel and pick up earliest-event locations.
   */
  async recomputeOrgMonths(
    orgId: number,
    from: CalendarMonth,
    to: CalendarMonth,
    opts?: CohortMonthWriteOptions,
  ): Promise<CohortMonthWriteCounts> {
    const months = enumerateCalendarMonths(from, to)
    const counts: CohortMonthWriteCounts = {
      monthsVisited: 0,
      rowsDeleted: 0,
      rowsInserted: 0,
    }
    for (const { year, month } of months) {
      try {
        opts?.throwIfLostLease?.()
        const writeOptions =
          opts?.throwIfLostLease != null || opts?.fence != null
            ? {
                ...(opts.throwIfLostLease != null
                  ? { throwIfLostLease: opts.throwIfLostLease }
                  : {}),
                ...(opts.fence != null ? { fence: opts.fence } : {}),
              }
            : undefined
        const written =
          writeOptions == null
            ? await materializeOrgMonth(this.dataSource, orgId, year, month)
            : await materializeOrgMonth(this.dataSource, orgId, year, month, writeOptions)
        counts.monthsVisited += 1
        counts.rowsDeleted += written.rowsDeleted
        counts.rowsInserted += written.rowsInserted
      } catch (err) {
        if (err instanceof LostOrgIngestLeaseError) {
          throw new CohortMonthsStoppedError(counts, err)
        }
        if (err instanceof CohortFenceLostError) {
          throw new CohortMonthsStoppedError(counts, null)
        }
        throw err
      }
    }
    return counts
  }

  async listOrgMonthStatus(
    orgId: number,
    from: CalendarMonth,
    to: CalendarMonth,
  ): Promise<RptPatientCohortStatusResponse> {
    const months = enumerateCalendarMonths(from, to)
    if (months.length === 0) {
      return {
        from: calendarMonthToIsoMonth(from),
        to: calendarMonthToIsoMonth(to),
        months: [],
      }
    }

    const monthParams = months.flatMap(({ year, month }) => [year, month])

    const watermarkRows = await this.dataSource.query<
      Array<{ year: number; month: number; computedAt: Date | string }>
    >(
      `
      SELECT year, month, computed_at AS computedAt
      FROM rpt_org_monthly_cohort_materialized
      WHERE org_id = ?
        AND (${buildMonthFilterClause(months.length)})
      `,
      [orgId, ...monthParams],
    )

    const countRows = await this.dataSource.query<CohortCountRow[]>(
      `
      SELECT year, month, cohort_type AS cohortType, COUNT(DISTINCT patient_id) AS count
      FROM rpt_org_monthly_cohort_member
      WHERE org_id = ?
        AND (${buildMonthFilterClause(months.length)})
      GROUP BY year, month, cohort_type
      `,
      [orgId, ...monthParams],
    )

    const computedAtByKey = new Map<string, string>()
    for (const row of watermarkRows) {
      const computedAt = row.computedAt instanceof Date ? row.computedAt : new Date(row.computedAt)
      computedAtByKey.set(`${row.year}-${row.month}`, computedAt.toISOString())
    }

    const countByKey = new Map<string, number>()
    for (const row of countRows) {
      countByKey.set(`${row.year}-${row.month}-${row.cohortType}`, Number(row.count))
    }

    const monthStatuses: RptPatientCohortMonthStatus[] = months.map(({ year, month }) => ({
      year,
      month,
      computedAt: computedAtByKey.get(`${year}-${month}`) ?? null,
      newPatientCount: countByKey.get(`${year}-${month}-new_patient`) ?? 0,
      repurchaseCount: countByKey.get(`${year}-${month}-repurchase`) ?? 0,
    }))

    return {
      from: calendarMonthToIsoMonth(from),
      to: calendarMonthToIsoMonth(to),
      months: monthStatuses,
    }
  }
}

export function createRptPatientCohortsService(dataSource: DataSource): RptPatientCohortsService {
  return new RptPatientCohortsService(dataSource)
}

export { compareCalendarMonths }
