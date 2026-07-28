import type { ArchimedesSimResult } from '@quiver/types'

export type BreakoutOpsTotals = {
  revPerHourNow: number | null
  revPerHourFinal: number | null
  utilNow: number | null
  utilFinal: number | null
}

export type SimOpsFields = Pick<
  ArchimedesSimResult,
  'finalMonthly' | 'utilNow' | 'finalUtil' | 'usedHoursResolved' | 'revPerHourNow' | 'monthlyNow'
>

/** Available provider hours implied by the sim (capacity is constant over the horizon). */
export function availableHoursFromSim(
  sim: Pick<ArchimedesSimResult, 'utilNow' | 'usedHoursResolved' | 'revPerHourNow' | 'monthlyNow'>,
): number {
  // Prefer the hours implied by the displayed $/hour now so now/final stay on one scale.
  if (sim.revPerHourNow > 1e-9 && sim.monthlyNow > 0) return sim.monthlyNow / sim.revPerHourNow
  if (sim.utilNow > 1e-9) return sim.usedHoursResolved / sim.utilNow
  return 0
}

/**
 * Horizon $/hour on the same available-hours basis as `revPerHourNow`.
 * With fixed capacity this equals `revPerHourNow * (finalMonthly / monthlyNow)`.
 */
export function finalRevPerHourFromSim(sim: SimOpsFields): number | null {
  if (sim.revPerHourNow > 1e-9 && sim.monthlyNow > 1e-9) {
    return sim.revPerHourNow * (sim.finalMonthly / sim.monthlyNow)
  }
  const hours = availableHoursFromSim(sim)
  if (hours <= 0) return null
  return sim.finalMonthly / hours
}

export function opsFromSim(sim: SimOpsFields): BreakoutOpsTotals {
  return {
    revPerHourNow: sim.revPerHourNow > 0 ? sim.revPerHourNow : null,
    revPerHourFinal: finalRevPerHourFromSim(sim),
    utilNow: sim.utilNow,
    utilFinal: sim.finalUtil,
  }
}

/**
 * Hours-weighted $/hour and utilization across units (same weighting idea as the
 * plan dashboard utilization card).
 */
export function hoursWeightedOps(units: Array<{ sim: SimOpsFields }>): BreakoutOpsTotals {
  let hoursSum = 0
  let revNow = 0
  let revFinal = 0
  let utilNowWeighted = 0
  let utilFinalWeighted = 0

  for (const u of units) {
    const hours = availableHoursFromSim(u.sim)
    if (hours <= 0) continue
    hoursSum += hours
    revNow += u.sim.revPerHourNow * hours
    const finalRph = finalRevPerHourFromSim(u.sim)
    if (finalRph != null) revFinal += finalRph * hours
    utilNowWeighted += u.sim.utilNow * hours
    utilFinalWeighted += u.sim.finalUtil * hours
  }

  if (hoursSum <= 0) {
    return {
      revPerHourNow: null,
      revPerHourFinal: null,
      utilNow: null,
      utilFinal: null,
    }
  }

  return {
    revPerHourNow: revNow / hoursSum,
    revPerHourFinal: revFinal / hoursSum,
    utilNow: utilNowWeighted / hoursSum,
    utilFinal: utilFinalWeighted / hoursSum,
  }
}

/** Relative change from baseline → plan. Positive when plan > baseline. Null when baseline is ~0. */
export function relativeChange(baseline: number, plan: number): number | null {
  if (!(baseline > 0)) return null
  return (plan - baseline) / baseline
}

/** Format relative change for breakout (`+20%`, `−12%`, `0%`). */
export function formatRelativeChangePct(change: number): string {
  const pct = Math.round(change * 100)
  if (pct === 0) return '0%'
  const sign = pct > 0 ? '+' : '−'
  return `${sign}${Math.abs(pct)}%`
}

export function relativeChangeTone(change: number): 'up' | 'down' | 'flat' {
  const pct = Math.round(change * 100)
  if (pct === 0) return 'flat'
  return pct > 0 ? 'up' : 'down'
}

type GroupUnitRow = {
  groupSlug: string | null
  sim: SimOpsFields
  baselineSim: Pick<ArchimedesSimResult, 'finalAnnual'> & SimOpsFields
}

export type GroupBreakoutRollup = {
  ops: BreakoutOpsTotals
  baselineFinalAnnual: number
  baselineRevPerHourFinal: number | null
}

/**
 * Ancestor-inclusive group rollups for plan ops + baseline finals (same walk as money subtotals).
 */
export function accumulateGroupBreakoutRollups(
  units: GroupUnitRow[],
  groups: Array<{ slug: string; parentGroupSlug: string | null }>,
): Map<string, GroupBreakoutRollup> {
  const parentBySlug = new Map(groups.map((g) => [g.slug, g.parentGroupSlug]))
  const unitsByGroup = new Map<string, GroupUnitRow[]>()

  for (const u of units) {
    for (const slug of ancestorGroupSlugs(u.groupSlug, parentBySlug)) {
      const list = unitsByGroup.get(slug) ?? []
      list.push(u)
      unitsByGroup.set(slug, list)
    }
  }

  const out = new Map<string, GroupBreakoutRollup>()
  for (const [slug, list] of unitsByGroup) {
    const baselineOps = hoursWeightedOps(list.map((u) => ({ sim: u.baselineSim })))
    out.set(slug, {
      ops: hoursWeightedOps(list),
      baselineFinalAnnual: list.reduce((s, u) => s + u.baselineSim.finalAnnual, 0),
      baselineRevPerHourFinal: baselineOps.revPerHourFinal,
    })
  }
  return out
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
