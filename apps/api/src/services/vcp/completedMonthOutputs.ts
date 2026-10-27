import type { DataSource } from 'typeorm'
import {
  comparePlanMonths,
  isVcpPlanUnitUnattributed,
  planMonthsFromStart,
  type VcpCommittedOutputs,
  type VcpPlanMonth,
} from '@quiver/types'
import { OperatingUnitMemberLocation } from '../../entities/OperatingUnitMemberLocation'
import { Location } from '../../entities/Location'
import { IsNull } from 'typeorm'
import { UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import { queryActiveDatabaseLocationMonthSeries } from './vcpPlannerActiveDatabaseActuals'
import { queryHoursByLocationMonthly } from './vcpPlannerHoursAvailableActuals'
import { queryClosersByLocationMonthly } from './vcpPlannerNewPatientChannelActuals'
import { queryRevenueByLocationMonthly } from '../metrics/revenueByLocationMonth'
import { queryUnitActualsByLocationMonthly } from './vcpPlannerUnitActuals'
import { centsToDollars } from './vcpPlanMoney'
import {
  isoDateUtc,
  salesThroughDateExclusive,
  utcMonthPeriodDates,
  type TrailingMonthWindow,
} from './vcpTrailingWindow'

export type CompletedMonthKey = `${string}:${string}`

export type UnitLocationBind = {
  unitSlug: string
  targetOrgId: number | null
  locationId: number | null
  operatingUnitId: number | null
  unattributed: boolean
  scopeKey: string | null
}

export type CompletedMonthActuals = {
  outputs: Map<CompletedMonthKey, VcpCommittedOutputs>
  /** Last completed-month active database by unit slug. */
  dbSeedByUnit: Map<string, number>
  /** Measured active database per unit-month (`unitSlug:YYYY-MM`). */
  dbByUnitMonth: Map<CompletedMonthKey, number>
}

function monthWindow(start: VcpPlanMonth, lastCompleted: VcpPlanMonth): TrailingMonthWindow {
  const startInclusive = new Date(Date.UTC(start.year, start.month - 1, 1, 0, 0, 0, 0))
  const endInclusive = new Date(
    Date.UTC(lastCompleted.year, lastCompleted.month, 0, 23, 59, 59, 999),
  )
  const endExclusive = new Date(Date.UTC(lastCompleted.year, lastCompleted.month, 1, 0, 0, 0, 0))
  const { periodStart } = utcMonthPeriodDates(start.year, start.month - 1)
  const { periodEnd } = utcMonthPeriodDates(lastCompleted.year, lastCompleted.month - 1)
  return {
    startInclusive,
    endInclusive,
    endExclusive,
    startDateInclusive: isoDateUtc(startInclusive),
    endDateExclusive: isoDateUtc(endExclusive),
    periodStart,
    periodEnd,
    salesThroughDateExclusive: salesThroughDateExclusive(),
  }
}

export function completedMonthKey(unitSlug: string, m: VcpPlanMonth): CompletedMonthKey {
  return `${unitSlug}:${m.year}-${String(m.month).padStart(2, '0')}`
}

/**
 * Active-database series months are 0-based (January = 0). Plan months are 1–12.
 * The `+1` matches planner primitives (`row.month + 1`).
 * Both the series write and the plan-month read use this key.
 */
export function activeDatabaseLocationMonthKey(
  locationId: number,
  row: { year: number; month: number },
): string {
  return `${locationId}:${row.year}-${row.month + 1}`
}

export async function resolveUnitLocationIds(
  dataSource: DataSource,
  unit: UnitLocationBind,
): Promise<number[]> {
  if (unit.unattributed || isVcpPlanUnitUnattributed(unit.scopeKey)) {
    return [UNATTRIBUTED_LOCATION_ID]
  }
  if (unit.locationId != null) return [unit.locationId]
  if (unit.operatingUnitId != null) {
    const members = await dataSource.getRepository(OperatingUnitMemberLocation).find({
      where: { groupUnitId: unit.operatingUnitId },
      select: ['locationId'],
    })
    return members.map((m) => m.locationId)
  }
  if (unit.targetOrgId != null) {
    const locs = await dataSource.getRepository(Location).find({
      where: { orgId: unit.targetOrgId, deactivatedAt: IsNull() },
      select: ['id'],
    })
    return locs.map((l) => l.id)
  }
  return []
}

export async function queryCompletedMonthOutputs(
  dataSource: DataSource,
  params: {
    orgIds: number[]
    start: VcpPlanMonth
    lastCompleted: VcpPlanMonth
    units: UnitLocationBind[]
  },
): Promise<CompletedMonthActuals> {
  const outputs = new Map<CompletedMonthKey, VcpCommittedOutputs>()
  const dbSeedByUnit = new Map<string, number>()
  const dbByUnitMonth = new Map<CompletedMonthKey, number>()
  if (comparePlanMonths(params.lastCompleted, params.start) < 0) {
    return { outputs, dbSeedByUnit, dbByUnitMonth }
  }
  if (params.orgIds.length === 0 || params.units.length === 0) {
    return { outputs, dbSeedByUnit, dbByUnitMonth }
  }

  const window = monthWindow(params.start, params.lastCompleted)
  const completedMonths = planMonthsFromStart(
    params.start,
    (params.lastCompleted.year - params.start.year) * 12 +
      (params.lastCompleted.month - params.start.month) +
      1,
  )

  const locationSets = new Map<string, number[]>()
  for (const unit of params.units) {
    locationSets.set(unit.unitSlug, await resolveUnitLocationIds(dataSource, unit))
  }

  const allLocIds = [...new Set([...locationSets.values()].flat())]
  const hoursLocIds = allLocIds.filter((id) => id !== UNATTRIBUTED_LOCATION_ID)
  const dbLocIds = hoursLocIds

  const [revenueRows, unitRows, hoursRows, closerRows, dbRows] = await Promise.all([
    queryRevenueByLocationMonthly(dataSource, { orgIds: params.orgIds, window }),
    queryUnitActualsByLocationMonthly(dataSource, { orgIds: params.orgIds, window }),
    queryHoursByLocationMonthly(dataSource, {
      orgIds: params.orgIds,
      window,
      locationIds: hoursLocIds.length > 0 ? hoursLocIds : undefined,
    }),
    queryClosersByLocationMonthly(dataSource, { orgIds: params.orgIds, window }),
    queryActiveDatabaseLocationMonthSeries(dataSource, {
      orgIds: params.orgIds,
      window,
      locationIds: dbLocIds.length > 0 ? dbLocIds : undefined,
    }),
  ])

  const revByLocMonth = new Map<string, { priv: number; tpa: number }>()
  for (const row of revenueRows.rows) {
    revByLocMonth.set(`${row.locationId}:${row.year}-${row.month}`, {
      priv: row.privateCents,
      tpa: row.tpaCents,
    })
  }
  const unitsByLocMonth = new Map<string, { priv: number; tpa: number }>()
  for (const row of unitRows) {
    unitsByLocMonth.set(`${row.locationId}:${row.year}-${row.month}`, {
      priv: row.totalUnits - row.tpaUnits,
      tpa: row.tpaUnits,
    })
  }
  const hoursByLocMonth = new Map<string, number>()
  for (const row of hoursRows) {
    hoursByLocMonth.set(`${row.locationId}:${row.year}-${row.month}`, row.hours)
  }
  const closersByLocMonth = new Map<string, { priv: number; tpa: number }>()
  for (const row of closerRows) {
    closersByLocMonth.set(`${row.locationId}:${row.year}-${row.month}`, {
      priv: row.privateClosedCount,
      tpa: row.tpaClosedCount,
    })
  }
  const dbByLocMonth = new Map<string, number>()
  for (const row of dbRows) {
    dbByLocMonth.set(activeDatabaseLocationMonthKey(row.locationId, row), row.count)
  }

  for (const unit of params.units) {
    const locIds = locationSets.get(unit.unitSlug) ?? []
    const unattributed = unit.unattributed || isVcpPlanUnitUnattributed(unit.scopeKey)
    const measuredLocIds = locIds.filter((id) => id !== UNATTRIBUTED_LOCATION_ID)
    for (const m of completedMonths) {
      let privCents = 0
      let tpaCents = 0
      let unitsPriv = 0
      let unitsTpa = 0
      let buyersPriv = 0
      let buyersTpa = 0
      let hours = 0
      let db = 0
      for (const locId of locIds) {
        const k = `${locId}:${m.year}-${m.month}`
        const rev = revByLocMonth.get(k)
        if (rev != null) {
          privCents += rev.priv
          tpaCents += rev.tpa
        }
        const u = unitsByLocMonth.get(k)
        if (u != null) {
          unitsPriv += u.priv
          unitsTpa += u.tpa
        }
        const closers = closersByLocMonth.get(k)
        if (closers != null) {
          buyersPriv += closers.priv
          buyersTpa += closers.tpa
        }
        if (!unattributed) hours += hoursByLocMonth.get(k) ?? 0
      }
      for (const locId of measuredLocIds) {
        db +=
          dbByLocMonth.get(
            activeDatabaseLocationMonthKey(locId, { year: m.year, month: m.month - 1 }),
          ) ?? 0
      }
      const monthKeyForUnit = completedMonthKey(unit.unitSlug, m)
      outputs.set(monthKeyForUnit, {
        revenuePriv: centsToDollars(privCents),
        revenueTpa: centsToDollars(tpaCents),
        unitsPriv,
        unitsTpa,
        newBuyersPriv: buyersPriv,
        newBuyersTpa: buyersTpa,
        hoursAvailable: unattributed ? null : hours,
      })
      dbByUnitMonth.set(monthKeyForUnit, db)
    }
    const last = completedMonths[completedMonths.length - 1]
    if (last != null) {
      const seed = dbByUnitMonth.get(completedMonthKey(unit.unitSlug, last))
      if (seed != null) dbSeedByUnit.set(unit.unitSlug, seed)
    }
  }

  return { outputs, dbSeedByUnit, dbByUnitMonth }
}
