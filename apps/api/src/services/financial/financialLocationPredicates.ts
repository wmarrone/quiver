import {
  locationWindowForKind,
  type FinancialCatalog,
  type FinancialWindowKind,
} from './financialCatalog'
import { endOfLocalDayExclusive } from './locationMonthWindow'

export type SqlPredicate = {
  sql: string
  params: Record<string, Date | number>
}

export type { FinancialWindowKind }

/**
 * Per-location month window as an OR of `(loc = id AND instant in [start, end))`.
 * Default `windowKind` is the location-TZ instant month (`loc.window`). Suno-date
 * callers must pass `civilThroughAsOf` or `civilUpcoming` — attaching those
 * fields on the catalog does not change this helper.
 */
export function locationInstantWindowOr(
  locExpr: string,
  instantExpr: string,
  catalog: FinancialCatalog,
  prefix: string,
  windowKind: FinancialWindowKind = 'instant',
): SqlPredicate {
  if (catalog.locations.length === 0) return { sql: '1=0', params: {} }
  const parts: string[] = []
  const params: Record<string, Date | number> = {}
  catalog.locations.forEach((loc, i) => {
    const window = locationWindowForKind(loc, windowKind)
    const locKey = `${prefix}Loc${i}`
    const startKey = `${prefix}Start${i}`
    const endKey = `${prefix}End${i}`
    parts.push(
      `(${locExpr} = :${locKey} AND ${instantExpr} >= :${startKey} AND ${instantExpr} < :${endKey})`,
    )
    params[locKey] = loc.id
    params[startKey] = window.startInclusive
    params[endKey] = window.endExclusive
  })
  return { sql: `(${parts.join(' OR ')})`, params }
}

/**
 * Delivered services: location-TZ month AND before local end of the as-of day.
 */
export function locationServiceDeliveredWindowOr(
  locExpr: string,
  catalog: FinancialCatalog,
  asOf: Date,
  prefix: string,
): SqlPredicate {
  const month = locationInstantWindowOr(locExpr, 'visit.scheduledAt', catalog, prefix, 'instant')
  const eod = locationBeforeInstantOr(
    locExpr,
    'visit.scheduledAt',
    catalog.locations.map((loc) => ({
      locationId: loc.id,
      before: endOfLocalDayExclusive(asOf, loc.timeZone),
    })),
    `${prefix}Eod`,
  )
  return { sql: `(${month.sql} AND ${eod.sql})`, params: { ...month.params, ...eod.params } }
}

/** Per-location exclusive upper bound: `(loc = id AND instant < before)`. */
export function locationBeforeInstantOr(
  locExpr: string,
  instantExpr: string,
  bounds: ReadonlyArray<{ locationId: number; before: Date }>,
  prefix: string,
): SqlPredicate {
  if (bounds.length === 0) return { sql: '1=0', params: {} }
  const parts: string[] = []
  const params: Record<string, Date | number> = {}
  bounds.forEach((bound, i) => {
    const locKey = `${prefix}Loc${i}`
    const beforeKey = `${prefix}Before${i}`
    parts.push(`(${locExpr} = :${locKey} AND ${instantExpr} < :${beforeKey})`)
    params[locKey] = bound.locationId
    params[beforeKey] = bound.before
  })
  return { sql: `(${parts.join(' OR ')})`, params }
}
