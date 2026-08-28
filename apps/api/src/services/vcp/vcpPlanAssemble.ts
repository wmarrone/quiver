import {
  comparePlanMonths,
  currentPlanMonth,
  isCompletedPlanMonth,
  monthKey,
  normalizeVcpPlanActiveScenarioId,
  type VcpCommittedOutputs,
  type VcpPlanCalendarMonthPoint,
  type VcpPlanGroupResponse,
  type VcpPlanGroupSubtotal,
  type VcpPlanMoneyTotal,
  type VcpPlanProjectResponse,
  type VcpPlanSimResult,
  type VcpPlanUnitProjection,
  type VcpPlanMonth,
} from '@quiver/types'
import { centsToDollars, dollarsToCents } from './vcpPlanMoney'
import { completedMonthKey, type CompletedMonthActuals } from './completedMonthOutputs'

function emptyOutputs(): VcpCommittedOutputs {
  return {
    revenuePriv: 0,
    revenueTpa: 0,
    unitsPriv: 0,
    unitsTpa: 0,
    newBuyersPriv: 0,
    newBuyersTpa: 0,
    hoursAvailable: 0,
  }
}

export function outputsFromEnginePoint(
  pt: VcpPlanCalendarMonthPoint,
  hoursAvailable: number | null,
): VcpCommittedOutputs {
  return {
    revenuePriv: pt.revPriv,
    revenueTpa: pt.revTpa,
    unitsPriv: pt.haidPriv,
    unitsTpa: pt.haidTpa,
    newBuyersPriv: pt.buyersPriv,
    newBuyersTpa: pt.fitsTpa,
    hoursAvailable,
  }
}

export function applyCommittedToPoint(
  pt: VcpPlanCalendarMonthPoint,
  committed: VcpCommittedOutputs,
): VcpPlanCalendarMonthPoint {
  return {
    ...pt,
    revenue: committed.revenuePriv + committed.revenueTpa,
    revPriv: committed.revenuePriv,
    revTpa: committed.revenueTpa,
    haidPriv: committed.unitsPriv,
    haidTpa: committed.unitsTpa,
    buyersPriv: committed.newBuyersPriv,
    fitsTpa: committed.newBuyersTpa,
    newBuyers: committed.newBuyersPriv + committed.newBuyersTpa,
    committed,
  }
}

type ForwardScalars = Pick<
  VcpPlanSimResult,
  'availNewResolved' | 'tpaNewResolved' | 'usedHoursResolved' | 'revPerHourNow'
>

function rebuildSim(
  series: VcpPlanCalendarMonthPoint[],
  asOf: Date,
  scalars?: Partial<ForwardScalars>,
): VcpPlanSimResult {
  let cum = 0
  const rebuilt = series.map((pt) => {
    cum += pt.revenue
    return { ...pt, cumRev: cum }
  })
  const first = rebuilt[0]
  const last = rebuilt[rebuilt.length - 1]
  const now = currentPlanMonth(asOf)
  const currentPt =
    rebuilt.find((p) => p.year === now.year && p.monthOfYear === now.month) ?? first
  return {
    series: rebuilt,
    cumRev: last?.cumRev ?? 0,
    monthlyNow: currentPt?.revenue ?? 0,
    annualNow: (currentPt?.revenue ?? 0) * 12,
    finalMonthly: last?.revenue ?? 0,
    finalAnnual: (last?.revenue ?? 0) * 12,
    finalDB: last?.DB ?? 0,
    utilNow: currentPt?.util ?? 0,
    finalUtil: last?.util ?? 0,
    wastedNow: currentPt?.wasted ?? 0,
    totalWasted: rebuilt.reduce((s, p) => s + p.wasted, 0),
    wastedPrivNow: currentPt?.wastedPriv ?? 0,
    wastedTpaNow: currentPt?.wastedTpa ?? 0,
    haidPrivNow: currentPt?.haidPriv ?? 0,
    haidTpaNow: currentPt?.haidTpa ?? 0,
    haidPrivFinal: last?.haidPriv ?? 0,
    haidTpaFinal: last?.haidTpa ?? 0,
    revPerHourNow: scalars?.revPerHourNow ?? 0,
    tpaRevShareNow:
      currentPt != null && currentPt.revenue > 0 ? currentPt.revTpa / currentPt.revenue : 0,
    availNewResolved: scalars?.availNewResolved ?? 0,
    tpaNewResolved: scalars?.tpaNewResolved ?? 0,
    usedHoursResolved: scalars?.usedHoursResolved ?? 0,
  }
}

function moneyFromCommitted(unitSeries: VcpPlanCalendarMonthPoint[][]): VcpPlanMoneyTotal {
  let cents = 0
  const now = currentPlanMonth()
  let monthlyNow = 0
  let finalMonthly = 0
  for (const series of unitSeries) {
    for (const pt of series) {
      const committed = pt.committed ?? outputsFromEnginePoint(pt, null)
      const dollars = committed.revenuePriv + committed.revenueTpa
      cents += dollarsToCents(dollars)
      if (pt.year === now.year && pt.monthOfYear === now.month) {
        monthlyNow += dollars
      }
    }
    const last = series[series.length - 1]
    if (last != null) {
      const committed = last.committed ?? outputsFromEnginePoint(last, null)
      finalMonthly += committed.revenuePriv + committed.revenueTpa
    }
  }
  return {
    cumRev: centsToDollars(cents),
    monthlyNow,
    annualNow: monthlyNow * 12,
    finalMonthly,
    finalAnnual: finalMonthly * 12,
  }
}

export function placeholderCompletedSeries(
  months: VcpPlanMonth[],
  dbByMonth?: Map<string, number>,
): VcpPlanCalendarMonthPoint[] {
  return months.map((m, i) => ({
    month: i + 1,
    year: m.year,
    monthOfYear: m.month,
    completed: true,
    DB: dbByMonth?.get(monthKey(m)) ?? 0,
    revenue: 0,
    cumRev: 0,
    revPriv: 0,
    revTpa: 0,
    newBuyers: 0,
    fitsTpa: 0,
    buyersPriv: 0,
    repurchasers: 0,
    haidPriv: 0,
    haidTpa: 0,
    wasted: 0,
    wastedPriv: 0,
    wastedTpa: 0,
    util: 0,
  }))
}

export function stitchUnitSeries(args: {
  unitSlug: string
  sim: VcpPlanSimResult
  baselineSim: VcpPlanSimResult
  actuals?: CompletedMonthActuals
  authoredOutputs?: Record<string, Partial<VcpCommittedOutputs> | undefined>
  endMonth?: VcpPlanMonth | null
  hoursFallback: number | null
  excludeAfterEnd: boolean
  asOf?: Date
}): { sim: VcpPlanSimResult; baselineSim: VcpPlanSimResult } {
  const asOf = args.asOf ?? new Date()
  const mapSeries = (src: VcpPlanSimResult, isBaseline: boolean): VcpPlanCalendarMonthPoint[] => {
    const out: VcpPlanCalendarMonthPoint[] = []
    for (const raw of src.series) {
      let pt = raw
      const cal: VcpPlanMonth = { year: pt.year, month: pt.monthOfYear }
      if (
        args.excludeAfterEnd &&
        args.endMonth != null &&
        comparePlanMonths(cal, args.endMonth) > 0
      ) {
        continue
      }
      const completed = isCompletedPlanMonth(cal, asOf)
      let committed: VcpCommittedOutputs
      if (completed && args.actuals != null) {
        committed =
          args.actuals.outputs.get(completedMonthKey(args.unitSlug, cal)) ??
          emptyOutputs()
        if (args.hoursFallback === null) committed = { ...committed, hoursAvailable: null }
      } else {
        committed = outputsFromEnginePoint(pt, args.hoursFallback)
      }
      const authored = args.authoredOutputs?.[monthKey(cal)]
      if (!isBaseline && authored != null) {
        committed = { ...committed, ...authored }
      }
      const engineHours = completed ? null : args.hoursFallback
      const engine = {
        revenue: pt.revenue,
        revPriv: pt.revPriv,
        revTpa: pt.revTpa,
        haidPriv: pt.haidPriv,
        haidTpa: pt.haidTpa,
        newBuyers: pt.newBuyers,
        buyersPriv: pt.buyersPriv,
        fitsTpa: pt.fitsTpa,
        hoursAvailable: engineHours,
      }
      if (completed && args.actuals != null) {
        const measuredDb = args.actuals.dbByUnitMonth?.get(completedMonthKey(args.unitSlug, cal))
        if (measuredDb != null) pt = { ...pt, DB: measuredDb }
      }
      const next = applyCommittedToPoint(
        { ...pt, completed, engine: diverge(engine, committed) ? engine : undefined },
        isBaseline && completed && args.actuals != null
          ? (args.actuals.outputs.get(completedMonthKey(args.unitSlug, cal)) ?? committed)
          : committed,
      )
      out.push(next)
    }
    return out
  }

  const simSeries = mapSeries(args.sim, false)
  const baseSeries = mapSeries(args.baselineSim, true)
  return {
    sim: rebuildSim(simSeries, asOf, args.sim),
    baselineSim: rebuildSim(baseSeries, asOf, args.baselineSim),
  }
}

function diverge(
  engine: NonNullable<VcpPlanCalendarMonthPoint['engine']>,
  committed: VcpCommittedOutputs,
): boolean {
  const hoursMatch =
    (engine.hoursAvailable ?? null) === committed.hoursAvailable ||
    (engine.hoursAvailable == null && committed.hoursAvailable == null)
  return (
    Math.round(engine.revPriv) !== Math.round(committed.revenuePriv) ||
    Math.round(engine.revTpa) !== Math.round(committed.revenueTpa) ||
    Math.round(engine.haidPriv) !== Math.round(committed.unitsPriv) ||
    Math.round(engine.haidTpa) !== Math.round(committed.unitsTpa) ||
    Math.round(engine.buyersPriv) !== Math.round(committed.newBuyersPriv) ||
    Math.round(engine.fitsTpa) !== Math.round(committed.newBuyersTpa) ||
    !hoursMatch
  )
}

export function rollupAssembledProject(args: {
  projectionMonths: 12 | 24 | 36 | 60
  tornadoPct: 5 | 10 | 20
  publishedRevisionNumber?: number | null
  draftRevisionNumber?: number | null
  needsStartMonth?: boolean
  leverRankingUnavailable?: boolean
  units: VcpPlanUnitProjection[]
  groups: VcpPlanGroupResponse[]
  planTopLevers: VcpPlanProjectResponse['planTopLevers']
}): VcpPlanProjectResponse {
  const planTotalMoney = moneyFromCommitted(args.units.map((u) => u.sim.series))
  const planBaselineMoney = moneyFromCommitted(args.units.map((u) => u.baselineSim.series))

  const groupSubtotals: VcpPlanGroupSubtotal[] = args.groups.map((g) => {
    const childSlugs = new Set<string>()
    const collect = (slug: string) => {
      childSlugs.add(slug)
      for (const c of args.groups) {
        if (c.parentGroupSlug === slug) collect(c.slug)
      }
    }
    collect(g.slug)
    const members = args.units.filter((u) => u.groupSlug != null && childSlugs.has(u.groupSlug))
    const money = moneyFromCommitted(members.map((u) => u.sim.series))
    return {
      groupSlug: g.slug,
      name: g.name,
      ...money,
      unitCount: members.length,
    }
  })

  return {
    projectionMonths: args.projectionMonths,
    tornadoPct: args.tornadoPct,
    publishedRevisionNumber: args.publishedRevisionNumber ?? null,
    draftRevisionNumber: args.draftRevisionNumber ?? null,
    needsStartMonth: args.needsStartMonth,
    leverRankingUnavailable: args.leverRankingUnavailable,
    units: args.units,
    groupSubtotals,
    planTotal: { ...planTotalMoney, unitCount: args.units.length },
    planBaseline: planBaselineMoney,
    planTopLevers: args.planTopLevers,
  }
}

export function activeScenarioEndMonth(model: {
  activeScenarioId?: string | null
  scenarios?: Array<{ id: string; endMonth?: VcpPlanMonth | null }>
}): VcpPlanMonth | null {
  const id = normalizeVcpPlanActiveScenarioId(model.activeScenarioId)
  if (id == null) return null
  return model.scenarios?.find((s) => s.id === id)?.endMonth ?? null
}

export function assembleFrozenUnitSeries(
  rows: Array<{
    year: number
    month: number
    payload: {
      engine?: VcpPlanCalendarMonthPoint['engine'] & { hoursAvailable?: number | null }
      outputs: VcpCommittedOutputs
      baseline?: { engine?: VcpPlanCalendarMonthPoint['engine']; outputs: VcpCommittedOutputs }
      db?: number
    }
  }>,
  asOf: Date = new Date(),
): { sim: VcpPlanSimResult; baselineSim: VcpPlanSimResult } {
  const sorted = [...rows].sort((a, b) => a.year - b.year || a.month - b.month)
  const publicOutputs = (stored: VcpCommittedOutputs): VcpCommittedOutputs => ({
    ...stored,
    revenuePriv: centsToDollars(stored.revenuePriv),
    revenueTpa: centsToDollars(stored.revenueTpa),
  })
  const toPoint = (
    row: (typeof sorted)[number],
    i: number,
    outputs: VcpCommittedOutputs,
    engine: VcpPlanCalendarMonthPoint['engine'] | undefined,
  ): VcpPlanCalendarMonthPoint =>
    applyCommittedToPoint(
      {
        month: i + 1,
        year: row.year,
        monthOfYear: row.month,
        completed: isCompletedPlanMonth({ year: row.year, month: row.month }, asOf),
        DB: row.payload.db ?? 0,
        revenue: outputs.revenuePriv + outputs.revenueTpa,
        cumRev: 0,
        revPriv: outputs.revenuePriv,
        revTpa: outputs.revenueTpa,
        newBuyers: outputs.newBuyersPriv + outputs.newBuyersTpa,
        fitsTpa: outputs.newBuyersTpa,
        buyersPriv: outputs.newBuyersPriv,
        repurchasers: 0,
        haidPriv: outputs.unitsPriv,
        haidTpa: outputs.unitsTpa,
        wasted: 0,
        wastedPriv: 0,
        wastedTpa: 0,
        util: 0,
        engine,
      },
      outputs,
    )
  const simSeries = sorted.map((row, i) =>
    toPoint(row, i, publicOutputs(row.payload.outputs), row.payload.engine),
  )
  const baseSeries = sorted.map((row, i) =>
    toPoint(
      row,
      i,
      publicOutputs(row.payload.baseline?.outputs ?? row.payload.outputs),
      row.payload.baseline?.engine ?? row.payload.engine,
    ),
  )
  return {
    sim: rebuildSim(simSeries, asOf),
    baselineSim: rebuildSim(baseSeries, asOf),
  }
}

export function activeScenarioAuthoredDrivers(model: {
  activeScenarioId?: string | null
  scenarios?: Array<{
    id: string
    monthly?: Record<string, { drivers?: Partial<Record<string, number | boolean>> }>
  }>
}): Record<string, Partial<Record<string, number | boolean>> | undefined> {
  const id = normalizeVcpPlanActiveScenarioId(model.activeScenarioId)
  if (id == null) return {}
  const scn = model.scenarios?.find((s) => s.id === id)
  const out: Record<string, Partial<Record<string, number | boolean>> | undefined> = {}
  for (const [k, v] of Object.entries(scn?.monthly ?? {})) {
    if (v.drivers != null) out[k] = v.drivers
  }
  return out
}

export function activeScenarioAuthoredOutputs(model: {
  activeScenarioId?: string | null
  scenarios?: Array<{
    id: string
    monthly?: Record<string, { outputs?: Partial<VcpCommittedOutputs> }>
  }>
}): Record<string, Partial<VcpCommittedOutputs> | undefined> {
  const id = normalizeVcpPlanActiveScenarioId(model.activeScenarioId)
  if (id == null) return {}
  const scn = model.scenarios?.find((s) => s.id === id)
  const out: Record<string, Partial<VcpCommittedOutputs> | undefined> = {}
  for (const [k, v] of Object.entries(scn?.monthly ?? {})) {
    if (v.outputs != null) out[k] = v.outputs
  }
  return out
}
