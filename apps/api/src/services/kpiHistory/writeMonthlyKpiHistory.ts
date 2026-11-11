import { DEFINITION_VERSION } from '@quiver/definitions'
import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { Location } from '../../entities/Location'
import {
  KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID,
  RptOrgLocationMonthlyKpiSnapshot,
  type MonthlyKpiPrimitives,
} from '../../entities/RptOrgLocationMonthlyKpiSnapshot'
import { assertCohortFence } from '../rpt/cohortRecomputeLock'
import {
  calendarMonthKey,
  enumerateCalendarMonths,
  type CalendarMonth,
} from '../rpt/rptProviderHoursService'
import { queryDeliveredByLocationMonth } from '../metrics/deliveredEvents'
import { queryActiveDatabaseCountsByLocation } from '../metrics/activeDatabaseByLocation'
import { queryActiveDatabasePracticeDistinct } from '../vcp/vcpPlannerActiveDatabaseActuals'
import { gatherPlannerPrimitives } from '../vcp/vcpPlannerPrimitives'
import { utcMonthPeriodDates } from '../vcp/vcpTrailingWindow'
import { queryKpiHistoryMonthMoney } from './kpiHistoryFinancial'
import { earliestActivityByLocation, KPI_HISTORY_MAX_BACKFILL_MONTHS } from './kpiHistoryWindow'
import { KPI_HISTORY_COMPUTATION_VERSION, KpiHistoryMixedVersionError } from './kpiHistoryVersions'
import {
  emptyMonthlyKpiPrimitives,
  monthlyPrimitivesFromPlanner,
  poolMonthlyKpiPrimitives,
} from './poolMonthlyKpiPrimitives'

const CHUNK = 12

function compare(left: CalendarMonth, right: CalendarMonth): number {
  return left.year * 12 + left.month - (right.year * 12 + right.month)
}

function shift(month: CalendarMonth, delta: number): CalendarMonth {
  const index = month.year * 12 + (month.month - 1) + delta
  return { year: Math.floor(index / 12), month: (index % 12) + 1 }
}

function later(left: CalendarMonth, right: CalendarMonth): CalendarMonth {
  return compare(left, right) >= 0 ? left : right
}

function oneMonthWindow(year: number, month: number) {
  const start = new Date(Date.UTC(year, month - 1, 1))
  const endExclusive = new Date(Date.UTC(year, month, 1))
  const period = utcMonthPeriodDates(year, month - 1)
  return {
    start,
    endExclusive,
    window: {
      startInclusive: start,
      endInclusive: new Date(Date.UTC(year, month, 0)),
      endExclusive,
      startDateInclusive: period.periodStart,
      endDateExclusive: endExclusive.toISOString().slice(0, 10),
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      salesThroughDateExclusive: endExclusive.toISOString().slice(0, 10),
    },
  }
}

function chunksNewestFirst(months: readonly CalendarMonth[]): CalendarMonth[][] {
  const ordered = [...months].reverse()
  const out: CalendarMonth[][] = []
  for (let i = 0; i < ordered.length; i += CHUNK) out.push(ordered.slice(i, i + CHUNK))
  return out
}

/** Location sum stays on `activeDatabase`. The distinct count is its own field. */
export function practiceSliceFromStored(
  rows: readonly MonthlyKpiPrimitives[],
  distinct: number,
): MonthlyKpiPrimitives {
  const pooled = poolMonthlyKpiPrimitives(rows)
  pooled.primitives.activeDatabasePracticeDistinct = distinct
  return pooled.primitives
}

function locationTargets(
  activity: ReadonlyMap<number, CalendarMonth>,
  floor: CalendarMonth,
  activeIds: ReadonlySet<number>,
): Map<number, CalendarMonth> {
  const targets = new Map<number, CalendarMonth>()
  for (const locationId of activeIds) {
    const first = activity.get(locationId)
    if (first == null) continue
    targets.set(locationId, later(first, floor))
  }
  return targets
}

function idsForMonth(
  point: CalendarMonth,
  activeIds: ReadonlySet<number>,
  targets: ReadonlyMap<number, CalendarMonth>,
  stored: ReadonlySet<number>,
): number[] {
  const ids = new Set<number>()
  for (const locationId of stored) {
    if (locationId >= 0) ids.add(locationId)
  }
  for (const locationId of activeIds) {
    const target = targets.get(locationId)
    if (target == null || compare(point, target) < 0) continue
    ids.add(locationId)
  }
  return [...ids]
}

async function storedLocationIds(
  dataSource: DataSource,
  orgId: number,
  year: number,
  month: number,
): Promise<Set<number>> {
  const rows = await dataSource.getRepository(RptOrgLocationMonthlyKpiSnapshot).find({
    where: { orgId, year, month },
    select: ['locationId'],
  })
  return new Set(rows.map((row) => row.locationId).filter((id) => id >= 0))
}

export type WriteMonthlyKpiHistoryOptions = {
  holder: string
  throwIfStopped?: () => void
  versions?: { computation: number; definition: number }
  mappingRevision?: number | null
  monthsWritten?: Set<string>
}

/**
 * Upsert one org's months inside the cohort fence. Never deletes.
 * The `-1` row is the sum of the stored location rows for that month,
 * plus one distinct-patient count. It is not the in-memory gather.
 */
export async function writeMonthlyKpiHistory(
  dataSource: DataSource,
  orgId: number,
  from: CalendarMonth,
  to: CalendarMonth,
  options: WriteMonthlyKpiHistoryOptions,
): Promise<number> {
  const versions = options.versions ?? {
    computation: KPI_HISTORY_COMPUTATION_VERSION,
    definition: DEFINITION_VERSION,
  }
  const holder = options.holder
  const active = await dataSource.getRepository(Location).find({
    where: { orgId, deactivatedAt: IsNull() },
    select: ['id'],
  })
  const activeIds = new Set(active.map((row) => row.id))
  activeIds.add(0)
  const activity = await earliestActivityByLocation(dataSource, orgId)
  const floor = shift(to, -(KPI_HISTORY_MAX_BACKFILL_MONTHS - 1))
  const targets = locationTargets(activity, floor, activeIds)
  let written = 0
  for (const chunk of chunksNewestFirst(enumerateCalendarMonths(from, to))) {
    options.throwIfStopped?.()
    for (const point of chunk) {
      const monthRows = await writeMonth(dataSource, orgId, point, activeIds, targets, holder, {
        versions,
        mappingRevision: options.mappingRevision,
      })
      if (monthRows > 0) options.monthsWritten?.add(calendarMonthKey(point.year, point.month))
      written += monthRows
    }
  }
  return written
}

async function writeMonth(
  dataSource: DataSource,
  orgId: number,
  point: CalendarMonth,
  activeIds: ReadonlySet<number>,
  targets: ReadonlyMap<number, CalendarMonth>,
  holder: string,
  options: {
    versions: { computation: number; definition: number }
    mappingRevision?: number | null
  },
): Promise<number> {
  const stored = await storedLocationIds(dataSource, orgId, point.year, point.month)
  const ids = idsForMonth(point, activeIds, targets, stored)
  if (ids.length === 0) return 0
  const bounds = oneMonthWindow(point.year, point.month)
  const gathered = await gatherPlannerPrimitives(dataSource, {
    orgIds: [orgId],
    window: bounds.window,
  })
  const money = await queryKpiHistoryMonthMoney(dataSource, {
    orgId,
    locationIds: ids,
    start: bounds.start,
    end: bounds.endExclusive,
  })
  const delivered = await queryDeliveredByLocationMonth(dataSource, {
    orgIds: [orgId],
    window: bounds.window,
  })
  const byLocation = new Map<number, MonthlyKpiPrimitives>()
  for (const locationId of ids) {
    const planner = gathered.byLocation.get(locationId)
    const primitives =
      planner == null
        ? emptyMonthlyKpiPrimitives()
        : monthlyPrimitivesFromPlanner(planner, {
            invoicedCents: 0,
            deliveredCents: 0,
            deliveredUnverifiedCents: 0,
            collectedCents: 0,
            adjustmentCents: 0,
            draftPaymentCents: 0,
            refundCents: 0,
          })
    const cents = money.get(locationId)
    if (cents != null) Object.assign(primitives, cents)
    byLocation.set(locationId, primitives)
  }
  for (const row of delivered) {
    const cell = byLocation.get(row.locationId)
    if (cell == null) continue
    cell.deliveredCents += row.netCents
    cell.deliveredUnverifiedCents += row.unverifiedCents
  }
  const distinct = await queryActiveDatabasePracticeDistinct(dataSource, {
    orgId,
    year: point.year,
    month: point.month - 1,
  })
  const perLocation = await queryActiveDatabaseCountsByLocation(dataSource, {
    orgId,
    year: point.year,
    month: point.month - 1,
  })
  for (const [locationId, primitives] of byLocation) {
    primitives.activeDatabase = perLocation.get(locationId) ?? 0
  }
  let written = 0
  await dataSource.transaction(async (manager) => {
    written = await upsertKpiHistoryMonth(manager, orgId, point, holder, byLocation, distinct, {
      versions: options.versions,
      mappingRevision: options.mappingRevision,
    })
  })
  return written
}

/** Inside the month transaction. A mixed version throws so the location upserts roll back with it. */
export async function upsertKpiHistoryMonth(
  manager: EntityManager,
  orgId: number,
  point: CalendarMonth,
  holder: string,
  byLocation: ReadonlyMap<number, MonthlyKpiPrimitives>,
  distinct: number,
  options: {
    versions?: { computation: number; definition: number }
    mappingRevision?: number | null
  } = {},
): Promise<number> {
  const versions = options.versions ?? {
    computation: KPI_HISTORY_COMPUTATION_VERSION,
    definition: DEFINITION_VERSION,
  }
  const mappingRevision = options.mappingRevision
  await assertCohortFence((sql, params) => manager.query(sql, params), orgId, holder)
  const repo = manager.getRepository(RptOrgLocationMonthlyKpiSnapshot)
  const computedAt = new Date()
  for (const [locationId, primitives] of byLocation) {
    await repo.upsert(
      rowOf(orgId, locationId, point, primitives, computedAt, { versions, mappingRevision }),
      ['orgId', 'locationId', 'year', 'month'],
    )
  }
  const stored = await repo.find({ where: { orgId, year: point.year, month: point.month } })
  const locations = stored.filter((row) => row.locationId >= 0)
  const seen = new Set(locations.map((row) => `${row.computationVersion}:${row.definitionVersion}`))
  if (seen.size > 1) throw new KpiHistoryMixedVersionError()
  const practice = practiceSliceFromStored(
    locations.map((row) => row.primitives),
    distinct,
  )
  await repo.upsert(
    rowOf(orgId, KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID, point, practice, computedAt, {
      versions,
      mappingRevision,
    }),
    ['orgId', 'locationId', 'year', 'month'],
  )
  return byLocation.size + 1
}

function rowOf(
  orgId: number,
  locationId: number,
  point: CalendarMonth,
  primitives: MonthlyKpiPrimitives,
  computedAt: Date,
  options: {
    versions: { computation: number; definition: number }
    mappingRevision?: number | null
  },
) {
  const { versions, mappingRevision } = options
  return {
    orgId,
    locationId,
    year: point.year,
    month: point.month,
    primitives,
    computationVersion: versions.computation,
    definitionVersion: versions.definition,
    computedAt,
    ...(mappingRevision === undefined ? {} : { concessionMappingRevision: mappingRevision }),
  }
}
