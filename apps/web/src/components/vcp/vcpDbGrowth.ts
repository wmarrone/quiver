import type { ArchimedesSimResult } from '@quiver/types'

export type DbGrowthKind = 'growing' | 'shrinking' | 'flat'

/** Flat band matching Database Trajectory site counts (±0.5 patients). */
export const DB_GROWTH_EPS = 0.5

export function dbNowFromSim(sim: Pick<ArchimedesSimResult, 'series'>): number {
  return sim.series[0]?.DB ?? 0
}

export function dbGrowthKind(dbNow: number, finalDB: number): DbGrowthKind {
  const delta = finalDB - dbNow
  if (Math.abs(delta) <= DB_GROWTH_EPS) return 'flat'
  return delta > 0 ? 'growing' : 'shrinking'
}

export function unitDbGrowthKind(
  sim: Pick<ArchimedesSimResult, 'series' | 'finalDB'>,
): DbGrowthKind {
  return dbGrowthKind(dbNowFromSim(sim), sim.finalDB)
}

export function isDbShrinking(sim: Pick<ArchimedesSimResult, 'series' | 'finalDB'>): boolean {
  return unitDbGrowthKind(sim) === 'shrinking'
}

export function isDbGrowing(sim: Pick<ArchimedesSimResult, 'series' | 'finalDB'>): boolean {
  return unitDbGrowthKind(sim) === 'growing'
}

export type DbTotals = { dbNow: number; finalDB: number }

/** Sum starting and horizon DB across unit sims (plan rollup). */
export function sumUnitDbTotals(
  units: Array<{ sim: Pick<ArchimedesSimResult, 'series' | 'finalDB'> }>,
): DbTotals {
  let dbNow = 0
  let finalDB = 0
  for (const u of units) {
    dbNow += dbNowFromSim(u.sim)
    finalDB += u.sim.finalDB
  }
  return { dbNow, finalDB }
}

/**
 * Ancestor-inclusive group DB rollups (same walk as API `accumulateGroupSubtotals`).
 */
export function accumulateGroupDbTotals(
  units: Array<{
    groupSlug: string | null
    sim: Pick<ArchimedesSimResult, 'series' | 'finalDB'>
  }>,
  groups: Array<{ slug: string; parentGroupSlug: string | null }>,
): Map<string, DbTotals> {
  const parentBySlug = new Map(groups.map((g) => [g.slug, g.parentGroupSlug]))
  const groupAcc = new Map<string, DbTotals>()

  for (const u of units) {
    const dbNow = dbNowFromSim(u.sim)
    const finalDB = u.sim.finalDB
    for (const slug of ancestorGroupSlugs(u.groupSlug, parentBySlug)) {
      const acc = groupAcc.get(slug) ?? { dbNow: 0, finalDB: 0 }
      acc.dbNow += dbNow
      acc.finalDB += finalDB
      groupAcc.set(slug, acc)
    }
  }

  return groupAcc
}

function ancestorGroupSlugs(
  groupSlug: string | null,
  parentBySlug: ReadonlyMap<string, string | null>,
): string[] {
  if (groupSlug == null) return []
  const out: string[] = []
  const seen = new Set<string>()
  let cur: string | null = groupSlug
  while (cur != null) {
    if (seen.has(cur)) break
    seen.add(cur)
    out.push(cur)
    cur = parentBySlug.get(cur) ?? null
  }
  return out
}
