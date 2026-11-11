import { availableHoursFromSim } from '@/lib/archimedes/breakoutMetrics'
import {
  effectiveUnitInputs,
  type ArchimedesInputs,
  type ArchimedesSimResult,
  type VcpPlanDetailResponse,
  type VcpPlanProjectResponse,
  type VcpPlanUnitModel,
} from '@quiver/types'

export type PlanHaidAnnual = {
  priv: number
  tpa: number
  total: number
}

export type PlanWeightedRates = {
  closeRate: number | null
  atp: number | null
  tpaCloseRate: number | null
  tpaFitFee: number | null
  repurchaseRate: number | null
  declineRate: number | null
  declineIsAnnual: boolean
}

export type AtpProvenance = 'pulled' | 'unavailable' | 'mixed' | 'unknown'

export type PlanDriverRollup = {
  atpProvenance: AtpProvenance
  existingSeenProvenance: AtpProvenance
  wasteNow: number
  wastePrivNow: number
  wasteTpaNow: number
  haidStartAnnual: PlanHaidAnnual
  haidEndAnnual: PlanHaidAnnual
  tpaRevShareNow: number | null
  planRates: PlanWeightedRates
  baselineRates: PlanWeightedRates
  anyTpaEnabled: boolean
  availNewResolved: number
  tpaNewResolved: number
  usedHours: number
  availableHours: number
}

function emptyRates(): PlanWeightedRates {
  return {
    closeRate: null,
    atp: null,
    tpaCloseRate: null,
    tpaFitFee: null,
    repurchaseRate: null,
    declineRate: null,
    declineIsAnnual: true,
  }
}

/** Annualize a monthly HAID rate (same pattern as annualNow / finalAnnual). */
export function annualizeHaidMonthly(privMonthly: number, tpaMonthly: number): PlanHaidAnnual {
  const priv = privMonthly * 12
  const tpa = tpaMonthly * 12
  return { priv, tpa, total: priv + tpa }
}

type WeightedAcc = {
  weight: number
  closeRate: number
  atp: number
  tpaCloseRate: number
  tpaFitFee: number
  repurchaseRate: number
  declineRate: number
  declineAnnualVotes: number
  declineMonthlyVotes: number
  tpaEnabled: boolean
}

function newWeightedAcc(): WeightedAcc {
  return {
    weight: 0,
    closeRate: 0,
    atp: 0,
    tpaCloseRate: 0,
    tpaFitFee: 0,
    repurchaseRate: 0,
    declineRate: 0,
    declineAnnualVotes: 0,
    declineMonthlyVotes: 0,
    tpaEnabled: false,
  }
}

function accumulateRates(acc: WeightedAcc, inputs: ArchimedesInputs, weight: number): void {
  const w = Math.max(weight, 1)
  acc.weight += w
  acc.closeRate += inputs.closeRate * w
  acc.atp += inputs.atp * w
  acc.tpaCloseRate += inputs.tpaCloseRate * w
  acc.tpaFitFee += inputs.tpaFitFee * w
  acc.repurchaseRate += inputs.repurchaseRate * w
  acc.declineRate += inputs.declineRate * w
  if (inputs.declineIsAnnual) acc.declineAnnualVotes += 1
  else acc.declineMonthlyVotes += 1
  if (inputs.tpaEnabled) acc.tpaEnabled = true
}

function finalizeRates(acc: WeightedAcc): PlanWeightedRates {
  if (acc.weight <= 0) return emptyRates()
  return {
    closeRate: acc.closeRate / acc.weight,
    atp: acc.atp / acc.weight,
    tpaCloseRate: acc.tpaCloseRate / acc.weight,
    tpaFitFee: acc.tpaFitFee / acc.weight,
    repurchaseRate: acc.repurchaseRate / acc.weight,
    declineRate: acc.declineRate / acc.weight,
    declineIsAnnual: acc.declineAnnualVotes >= acc.declineMonthlyVotes,
  }
}

export function atpProvenanceOf(plan: VcpPlanDetailResponse): AtpProvenance {
  return provenanceOf(plan, (unit) => unit.model.pulledKeys?.includes('atp') === true)
}

export function existingSeenProvenanceOf(plan: VcpPlanDetailResponse): AtpProvenance {
  return provenanceOf(plan, (unit) => unit.model.base.existingSeenRate != null)
}

function provenanceOf(
  plan: VcpPlanDetailResponse,
  hasMeasured: (unit: VcpPlanDetailResponse['units'][number]) => boolean,
): AtpProvenance {
  if (plan.units.length === 0) return 'unknown'
  if (plan.units.some((unit) => unit.model.pulledKeys == null)) return 'unknown'
  const measured = plan.units.filter(hasMeasured).length
  if (measured === plan.units.length) return 'pulled'
  if (measured === 0) return 'unavailable'
  return 'mixed'
}

function modelBySlug(plan: VcpPlanDetailResponse): Map<string, VcpPlanUnitModel> {
  const map = new Map<string, VcpPlanUnitModel>()
  for (const u of plan.units) map.set(u.slug, u.model)
  return map
}

/**
 * Plan-wide operating drivers from projection sims + effective unit inputs.
 * HAID annual figures are first/last monthly run-rates × 12 (not year sums).
 */
export function rollupPlanDrivers(
  plan: VcpPlanDetailResponse,
  projection: VcpPlanProjectResponse,
): PlanDriverRollup {
  const models = modelBySlug(plan)
  const planAcc = newWeightedAcc()
  const baseAcc = newWeightedAcc()

  let wasteNow = 0
  let wastePrivNow = 0
  let wasteTpaNow = 0
  let haidPrivNow = 0
  let haidTpaNow = 0
  let haidPrivFinal = 0
  let haidTpaFinal = 0
  let tpaRevWeighted = 0
  let revWeight = 0
  let availNewResolved = 0
  let tpaNewResolved = 0
  let usedHours = 0
  let availableHours = 0

  for (const u of projection.units) {
    const sim = u.sim
    wasteNow += sim.wastedNow
    wastePrivNow += sim.wastedPrivNow
    wasteTpaNow += sim.wastedTpaNow
    haidPrivNow += sim.haidPrivNow
    haidTpaNow += sim.haidTpaNow
    haidPrivFinal += sim.haidPrivFinal
    haidTpaFinal += sim.haidTpaFinal
    availNewResolved += sim.availNewResolved
    tpaNewResolved += sim.tpaNewResolved
    usedHours += sim.usedHoursResolved
    availableHours += availableHoursFromSim(sim)

    const revW = Math.max(sim.monthlyNow, 0)
    if (revW > 0) {
      tpaRevWeighted += sim.tpaRevShareNow * revW
      revWeight += revW
    }

    const model = models.get(u.unitSlug)
    if (model == null) continue
    const weight = Math.max(sim.annualNow, 1)
    accumulateRates(planAcc, effectiveUnitInputs(model), weight)
    accumulateRates(baseAcc, model.base, weight)
  }

  return {
    atpProvenance: atpProvenanceOf(plan),
    existingSeenProvenance: existingSeenProvenanceOf(plan),
    wasteNow,
    wastePrivNow,
    wasteTpaNow,
    haidStartAnnual: annualizeHaidMonthly(haidPrivNow, haidTpaNow),
    haidEndAnnual: annualizeHaidMonthly(haidPrivFinal, haidTpaFinal),
    tpaRevShareNow: revWeight > 0 ? tpaRevWeighted / revWeight : null,
    planRates: finalizeRates(planAcc),
    baselineRates: finalizeRates(baseAcc),
    anyTpaEnabled: planAcc.tpaEnabled,
    availNewResolved,
    tpaNewResolved,
    usedHours,
    availableHours,
  }
}

/** Unit/group helpers for breakout driver columns. */
export function unitDriverInputs(model: VcpPlanUnitModel): {
  closeRate: number
  declineRate: number
} {
  const inputs = effectiveUnitInputs(model)
  return {
    closeRate: Number.isFinite(inputs.closeRate) ? inputs.closeRate : 0,
    declineRate: Number.isFinite(inputs.declineRate) ? inputs.declineRate : 0,
  }
}

export type BreakoutDriverMetrics = {
  wasteNow: number
  closeRate: number | null
  declineRate: number | null
}

export function weightedRateAcrossUnits(
  units: Array<{ sim: Pick<ArchimedesSimResult, 'annualNow'>; rate: number }>,
): number | null {
  let weight = 0
  let sum = 0
  for (const u of units) {
    const w = Math.max(u.sim.annualNow, 1)
    weight += w
    sum += u.rate * w
  }
  if (weight <= 0) return null
  return sum / weight
}

type DriverUnitRow = {
  groupSlug: string | null
  sim: Pick<ArchimedesSimResult, 'annualNow' | 'wastedNow'>
  closeRate: number
  declineRate: number
}

/**
 * Ancestor-inclusive group rollups for breakout Waste / Close / Decline columns.
 */
export function accumulateGroupDriverRollups(
  units: DriverUnitRow[],
  groups: Array<{ slug: string; parentGroupSlug: string | null }>,
): Map<string, BreakoutDriverMetrics> {
  const parentBySlug = new Map(groups.map((g) => [g.slug, g.parentGroupSlug]))
  const unitsByGroup = new Map<string, DriverUnitRow[]>()

  for (const u of units) {
    for (const slug of ancestorGroupSlugs(u.groupSlug, parentBySlug)) {
      const list = unitsByGroup.get(slug) ?? []
      list.push(u)
      unitsByGroup.set(slug, list)
    }
  }

  const out = new Map<string, BreakoutDriverMetrics>()
  for (const [slug, list] of unitsByGroup) {
    out.set(slug, {
      wasteNow: list.reduce((s, u) => s + u.sim.wastedNow, 0),
      closeRate: weightedRateAcrossUnits(list.map((u) => ({ sim: u.sim, rate: u.closeRate }))),
      declineRate: weightedRateAcrossUnits(list.map((u) => ({ sim: u.sim, rate: u.declineRate }))),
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
