import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import type { RptLocationMonthlyHoursSource } from '../../entities/RptLocationMonthlyHours'
import { RptLocationMonthlyHours } from '../../entities/RptLocationMonthlyHours'
import { RptProviderLocationAssignment } from '../../entities/RptProviderLocationAssignment'
import { Location } from '../../entities/Location'
import { isVcpPlannerLazyMaterialize } from '../../config/env'

const MS_PER_DAY = 86400000

type RepoHost = DataSource | EntityManager

export type CalendarMonth = {
  year: number
  /** 1–12 UTC calendar month. */
  month: number
}

export function calendarMonthFromUtcMonthIndex(year: number, monthIndex0: number): CalendarMonth {
  return { year, month: monthIndex0 + 1 }
}

export function calendarMonthKey(year: number, month: number): string {
  return `${year}-${month}`
}

function isoDateUtc(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function utcMonthBounds(year: number, monthIndex0: number): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, monthIndex0, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(year, monthIndex0 + 1, 0, 0, 0, 0, 0)),
  }
}

export function inclusiveDaySpan(start: Date, end: Date): number {
  if (end.getTime() < start.getTime()) {
    return 0
  }
  return Math.floor((end.getTime() - start.getTime()) / MS_PER_DAY) + 1
}

export function assignmentOverlapDaysInMonth(
  effectiveStart: string,
  effectiveEnd: string | null,
  year: number,
  monthIndex0: number,
): number {
  const { start: monthStart, end: monthEnd } = utcMonthBounds(year, monthIndex0)
  const assignmentStart = new Date(`${effectiveStart}T00:00:00.000Z`)
  const assignmentEnd = effectiveEnd != null ? new Date(`${effectiveEnd}T00:00:00.000Z`) : monthEnd
  const rangeStart = assignmentStart > monthStart ? assignmentStart : monthStart
  const rangeEnd = assignmentEnd < monthEnd ? assignmentEnd : monthEnd
  return inclusiveDaySpan(rangeStart, rangeEnd)
}

export function computeMonthlyHoursFromWeekly(weeklyHours: number, overlapDays: number): number {
  if (overlapDays <= 0 || weeklyHours <= 0) {
    return 0
  }
  return (weeklyHours * overlapDays) / 7
}

export function roundHours(value: number): number {
  return Math.round(value)
}

export function sumHours(values: readonly number[]): number {
  const total = values.reduce((sum, value) => sum + value, 0)
  return roundHours(total)
}

export class RptProviderHoursService {
  constructor(private readonly dataSource: DataSource) {}

  async computeLocationMonthlyHours(
    orgId: number,
    locationId: number,
    year: number,
    month: number,
    host: RepoHost = this.dataSource,
  ): Promise<number> {
    const monthIndex0 = month - 1
    const assignments = await host.getRepository(RptProviderLocationAssignment).find({
      where: {
        orgId,
        locationId,
        deactivatedAt: IsNull(),
      },
    })

    let total = 0
    for (const assignment of assignments) {
      const overlapDays = assignmentOverlapDaysInMonth(
        assignment.effectiveStart,
        assignment.effectiveEnd,
        year,
        monthIndex0,
      )
      const weeklyHours = parseFloat(assignment.weeklyHours) || 0
      total += computeMonthlyHoursFromWeekly(weeklyHours, overlapDays)
    }

    return roundHours(total)
  }

  async materializeLocationMonthlyHours(
    orgId: number,
    locationId: number,
    year: number,
    month: number,
    host: RepoHost = this.dataSource,
    throwIfLostLease?: () => void,
  ): Promise<RptLocationMonthlyHours> {
    const repo = host.getRepository(RptLocationMonthlyHours)
    const existing = await repo.findOne({ where: { orgId, locationId, year, month } })
    if (existing != null && existing.source === 'manual') {
      return existing
    }

    const hours = await this.computeLocationMonthlyHours(orgId, locationId, year, month, host)
    throwIfLostLease?.()
    if (existing != null) {
      existing.hours = hours.toFixed(2)
      existing.source = 'computed'
      existing.updatedByUserId = null
      return repo.save(existing)
    }

    return repo.save(
      repo.create({
        orgId,
        locationId,
        year,
        month,
        hours: hours.toFixed(2),
        source: 'computed' satisfies RptLocationMonthlyHoursSource,
        updatedByUserId: null,
      }),
    )
  }

  async setManualLocationMonthlyHours(
    orgId: number,
    locationId: number,
    year: number,
    month: number,
    hours: number,
    updatedByUserId: number,
  ): Promise<RptLocationMonthlyHours> {
    const repo = this.dataSource.getRepository(RptLocationMonthlyHours)
    const existing = await repo.findOne({ where: { orgId, locationId, year, month } })
    const normalized = roundHours(hours).toFixed(2)

    if (existing != null) {
      existing.hours = normalized
      existing.source = 'manual'
      existing.updatedByUserId = updatedByUserId
      return repo.save(existing)
    }

    return repo.save(
      repo.create({
        orgId,
        locationId,
        year,
        month,
        hours: normalized,
        source: 'manual',
        updatedByUserId,
      }),
    )
  }

  async recomputeLocationMonthlyHours(
    orgId: number,
    locationId: number,
    year: number,
    month: number,
  ): Promise<RptLocationMonthlyHours> {
    const repo = this.dataSource.getRepository(RptLocationMonthlyHours)
    const hours = await this.computeLocationMonthlyHours(orgId, locationId, year, month)
    const existing = await repo.findOne({ where: { orgId, locationId, year, month } })

    if (existing != null) {
      existing.hours = hours.toFixed(2)
      existing.source = 'computed'
      existing.updatedByUserId = null
      return repo.save(existing)
    }

    return repo.save(
      repo.create({
        orgId,
        locationId,
        year,
        month,
        hours: hours.toFixed(2),
        source: 'computed',
        updatedByUserId: null,
      }),
    )
  }

  async getOrEnsureLocationMonthlyHours(
    orgId: number,
    locationId: number,
    year: number,
    month: number,
  ): Promise<RptLocationMonthlyHours> {
    const repo = this.dataSource.getRepository(RptLocationMonthlyHours)
    const existing = await repo.findOne({ where: { orgId, locationId, year, month } })
    if (existing != null) {
      return existing
    }
    return this.materializeLocationMonthlyHours(orgId, locationId, year, month)
  }

  async recomputeMonthsFromCurrentForward(
    orgId: number,
    locationId: number,
    asOf: Date = new Date(),
  ): Promise<void> {
    const year = asOf.getUTCFullYear()
    const month = asOf.getUTCMonth() + 1
    await this.materializeMonthsInRange(
      orgId,
      locationId,
      { year, month },
      addCalendarMonths({ year, month }, 23),
    )
  }

  async materializeMonthsInRange(
    orgId: number,
    locationId: number,
    from: CalendarMonth,
    to: CalendarMonth,
    host: RepoHost = this.dataSource,
  ): Promise<void> {
    const months = enumerateCalendarMonths(from, to)
    for (const { year, month } of months) {
      await this.materializeLocationMonthlyHours(orgId, locationId, year, month, host)
    }
  }

  async sumOrgLocationHoursForMonth(orgId: number, year: number, month: number): Promise<number> {
    const locations = await this.dataSource.getRepository(Location).find({
      where: { orgId, deactivatedAt: IsNull() },
      order: { id: 'ASC' },
    })

    const totals = await Promise.all(
      locations.map(async (location) => {
        const snapshot = await this.getOrEnsureLocationMonthlyHours(orgId, location.id, year, month)
        return parseFloat(snapshot.hours) || 0
      }),
    )

    return sumHours(totals)
  }

  async sumRollupLocationHoursForMonth(
    orgIds: readonly number[],
    year: number,
    month: number,
  ): Promise<number> {
    if (orgIds.length === 0) {
      return 0
    }

    const byMonth = await this.sumRollupLocationHoursForMonths(orgIds, [{ year, month }])
    return byMonth.get(calendarMonthKey(year, month)) ?? 0
  }

  /**
   * Load every persisted hours cell for `orgIds` × `months`, keyed
   * `${orgId}:${locationId}:${year}-${month}`.
   */
  private async loadHoursCells(
    orgIds: readonly number[],
    months: readonly CalendarMonth[],
    locationIds?: number[],
  ): Promise<Map<string, RptLocationMonthlyHours>> {
    const monthSet = new Set(months.map((m) => calendarMonthKey(m.year, m.month)))
    const rows = await this.dataSource.getRepository(RptLocationMonthlyHours).find({
      where: {
        orgId: In([...orgIds]),
        ...(locationIds != null ? { locationId: In(locationIds) } : {}),
        year: In([...new Set(months.map((m) => m.year))]),
        month: In([...new Set(months.map((m) => m.month))]),
      },
    })

    const byCell = new Map<string, RptLocationMonthlyHours>()
    for (const row of rows) {
      const key = calendarMonthKey(row.year, row.month)
      if (!monthSet.has(key)) continue
      byCell.set(`${row.orgId}:${row.locationId}:${key}`, row)
    }
    return byCell
  }

  /** Active (org, location, month) cells that have no persisted hours row yet. */
  private async findMissingHoursCells(
    orgIds: readonly number[],
    months: readonly CalendarMonth[],
    existingByCell: Map<string, RptLocationMonthlyHours>,
    locationIds?: number[],
  ): Promise<Array<{ orgId: number; locationId: number; year: number; month: number }>> {
    const locations = await this.dataSource.getRepository(Location).find({
      where: {
        orgId: In([...orgIds]),
        ...(locationIds != null ? { id: In(locationIds) } : {}),
        deactivatedAt: IsNull(),
      },
      select: ['id', 'orgId'],
      order: { id: 'ASC' },
    })

    const missing: Array<{ orgId: number; locationId: number; year: number; month: number }> = []
    for (const location of locations) {
      for (const { year, month } of months) {
        const cellKey = `${location.orgId}:${location.id}:${calendarMonthKey(year, month)}`
        if (!existingByCell.has(cellKey)) {
          missing.push({ orgId: location.orgId, locationId: location.id, year, month })
        }
      }
    }
    return missing
  }

  /**
   * Fill every missing (active location, month) hours cell and return how many
   * rows were written. This is the precompute job's entry point: unlike the
   * request path it never consults `VCP_PLANNER_LAZY_MATERIALIZE`, because the
   * job is what that flag delegates the fills *to*.
   */
  async materializeRollupLocationHoursForMonths(
    orgIds: readonly number[],
    months: readonly CalendarMonth[],
    opts?: { throwIfLostLease?: () => void },
  ): Promise<number> {
    if (orgIds.length === 0 || months.length === 0) {
      return 0
    }

    const existingByCell = await this.loadHoursCells(orgIds, months)
    const missing = await this.findMissingHoursCells(orgIds, months, existingByCell)
    if (missing.length === 0) {
      return 0
    }

    const stop = opts?.throwIfLostLease
    if (stop != null) {
      for (const { orgId, locationId, year, month } of missing) {
        stop()
        await this.materializeLocationMonthlyHours(
          orgId,
          locationId,
          year,
          month,
          this.dataSource,
          stop,
        )
      }
      return missing.length
    }

    await Promise.all(
      missing.map(({ orgId, locationId, year, month }) =>
        this.materializeLocationMonthlyHours(orgId, locationId, year, month),
      ),
    )
    return missing.length
  }

  /**
   * Batch-load hours across orgs × months: one snapshot query, then materialize
   * only missing (org, location, month) cells in parallel.
   * Returns a map keyed by `${year}-${month}` (calendar month 1–12).
   *
   * Request-path fills are gated on `VCP_PLANNER_LAZY_MATERIALIZE`; when it is
   * off, missing cells contribute 0 and the precompute job owns the fills.
   *
   * `locationIds` narrows the cell universe to those locations. It must go
   * through this method rather than reading the table directly, so that
   * per-location totals keep the same fill and rounding semantics as the
   * practice roll-up and `sum(locations)` stays equal to the practice total.
   */
  async sumRollupLocationHoursForMonths(
    orgIds: readonly number[],
    months: readonly CalendarMonth[],
    opts: { locationIds?: number[] } = {},
  ): Promise<Map<string, number>> {
    const totals = new Map<string, number>()
    for (const { year, month } of months) {
      totals.set(calendarMonthKey(year, month), 0)
    }
    if (orgIds.length === 0 || months.length === 0) {
      return totals
    }

    const { locationIds } = opts
    const existingByCell = await this.loadHoursCells(orgIds, months, locationIds)
    const missing = await this.findMissingHoursCells(orgIds, months, existingByCell, locationIds)

    if (missing.length > 0) {
      if (isVcpPlannerLazyMaterialize()) {
        const materialized = await Promise.all(
          missing.map(({ orgId, locationId, year, month }) =>
            this.materializeLocationMonthlyHours(orgId, locationId, year, month),
          ),
        )
        for (const row of materialized) {
          existingByCell.set(
            `${row.orgId}:${row.locationId}:${calendarMonthKey(row.year, row.month)}`,
            row,
          )
        }
      } else {
        console.warn(
          `[rpt-hours] lazy materialize off; ${missing.length} missing hours cell(s) contribute 0 ` +
            `(precompute owns fills)`,
        )
      }
    }

    const hourBuckets = new Map<string, number[]>()
    for (const { year, month } of months) {
      hourBuckets.set(calendarMonthKey(year, month), [])
    }
    for (const row of existingByCell.values()) {
      const key = calendarMonthKey(row.year, row.month)
      const bucket = hourBuckets.get(key)
      if (bucket == null) continue
      bucket.push(parseFloat(row.hours) || 0)
    }
    for (const [key, values] of hourBuckets) {
      totals.set(key, sumHours(values))
    }
    return totals
  }

  /**
   * Same fill/rounding as {@link sumRollupLocationHoursForMonths}, keyed by
   * location rather than summed across the org.
   */
  async listRollupLocationMonthHours(
    orgIds: readonly number[],
    months: readonly CalendarMonth[],
    opts: { locationIds?: number[] } = {},
  ): Promise<Array<{ locationId: number; year: number; month: number; hours: number }>> {
    if (orgIds.length === 0 || months.length === 0) return []
    const { locationIds } = opts
    const existingByCell = await this.loadHoursCells(orgIds, months, locationIds)
    const missing = await this.findMissingHoursCells(orgIds, months, existingByCell, locationIds)
    if (missing.length > 0 && isVcpPlannerLazyMaterialize()) {
      const materialized = await Promise.all(
        missing.map(({ orgId, locationId, year, month }) =>
          this.materializeLocationMonthlyHours(orgId, locationId, year, month),
        ),
      )
      for (const row of materialized) {
        existingByCell.set(
          `${row.orgId}:${row.locationId}:${calendarMonthKey(row.year, row.month)}`,
          row,
        )
      }
    }
    const buckets = new Map<
      string,
      { locationId: number; year: number; month: number; values: number[] }
    >()
    for (const row of existingByCell.values()) {
      const key = `${row.locationId}:${calendarMonthKey(row.year, row.month)}`
      const bucket = buckets.get(key) ?? {
        locationId: row.locationId,
        year: row.year,
        month: row.month,
        values: [],
      }
      bucket.values.push(parseFloat(row.hours) || 0)
      buckets.set(key, bucket)
    }
    return [...buckets.values()].map((b) => ({
      locationId: b.locationId,
      year: b.year,
      month: b.month,
      hours: sumHours(b.values),
    }))
  }

  async listActiveLocationIds(orgId: number): Promise<number[]> {
    const locations = await this.dataSource.getRepository(Location).find({
      where: { orgId, deactivatedAt: IsNull() },
      select: ['id'],
      order: { id: 'ASC' },
    })
    return locations.map((location) => location.id)
  }

  async listMonthlySnapshotsForOrg(
    orgId: number,
    from: CalendarMonth,
    to: CalendarMonth,
  ): Promise<RptLocationMonthlyHours[]> {
    const months = enumerateCalendarMonths(from, to)
    const locationIds = await this.listActiveLocationIds(orgId)
    if (locationIds.length === 0 || months.length === 0) {
      return []
    }

    const snapshots: RptLocationMonthlyHours[] = []
    for (const { year, month } of months) {
      for (const locationId of locationIds) {
        snapshots.push(await this.getOrEnsureLocationMonthlyHours(orgId, locationId, year, month))
      }
    }
    return snapshots
  }
}

export function addCalendarMonths(from: CalendarMonth, count: number): CalendarMonth {
  const index = from.year * 12 + (from.month - 1) + count
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

export function enumerateCalendarMonths(from: CalendarMonth, to: CalendarMonth): CalendarMonth[] {
  const results: CalendarMonth[] = []
  let year = from.year
  let month = from.month

  while (year < to.year || (year === to.year && month <= to.month)) {
    results.push({ year, month })
    month++
    if (month > 12) {
      month = 1
      year++
    }
  }

  return results
}

export function parseCalendarMonth(value: string): CalendarMonth | null {
  const match = /^(\d{4})-(\d{2})$/.exec(value)
  if (match == null) {
    return null
  }
  const year = parseInt(match[1]!, 10)
  const month = parseInt(match[2]!, 10)
  if (month < 1 || month > 12) {
    return null
  }
  return { year, month }
}

export function calendarMonthToIsoMonth(value: CalendarMonth): string {
  return `${value.year}-${String(value.month).padStart(2, '0')}`
}

export function calendarMonthPeriodDates(month: CalendarMonth): {
  periodStart: string
  periodEnd: string
} {
  const monthIndex0 = month.month - 1
  return {
    periodStart: isoDateUtc(new Date(Date.UTC(month.year, monthIndex0, 1, 0, 0, 0, 0))),
    periodEnd: isoDateUtc(new Date(Date.UTC(month.year, monthIndex0 + 1, 0, 0, 0, 0, 0))),
  }
}

export function createRptProviderHoursService(dataSource: DataSource): RptProviderHoursService {
  return new RptProviderHoursService(dataSource)
}
