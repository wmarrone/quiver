import type { FinancialCatalog } from './financialCatalog'

export type SqlPredicate = {
  sql: string
  params: Record<string, Date | number>
}

/**
 * Per-location month window as an OR of `(loc = id AND instant in [start, end))`.
 * Push this into SQL so KPI and worklist queries do not load the union-window
 * set and then drop rows in process (R0 PHI lists / live dashboard volume).
 */
export function locationInstantWindowOr(
  locExpr: string,
  instantExpr: string,
  catalog: FinancialCatalog,
  prefix: string,
): SqlPredicate {
  if (catalog.locations.length === 0) return { sql: '1=0', params: {} }
  const parts: string[] = []
  const params: Record<string, Date | number> = {}
  catalog.locations.forEach((loc, i) => {
    const locKey = `${prefix}Loc${i}`
    const startKey = `${prefix}Start${i}`
    const endKey = `${prefix}End${i}`
    parts.push(
      `(${locExpr} = :${locKey} AND ${instantExpr} >= :${startKey} AND ${instantExpr} < :${endKey})`,
    )
    params[locKey] = loc.id
    params[startKey] = loc.window.startInclusive
    params[endKey] = loc.window.endExclusive
  })
  return { sql: `(${parts.join(' OR ')})`, params }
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
