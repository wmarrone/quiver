import { fmt$, fmt$k, pct } from '@/components/archimedes/format'
import { ArchimedesDifficultyBadge } from '@/components/archimedes/ArchimedesLeverRow'
import {
  dbNowFromSim,
  isDbGrowing,
  isDbShrinking,
  sumUnitDbTotals,
} from '@/components/vcp/vcpDbGrowth'
import { rollupPlanDrivers, type PlanDriverRollup } from '@/components/vcp/vcpPlanDriverMetrics'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from '@quiver/core-ui/components/charts'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@quiver/core-ui/components/ui/chart'
import { Callout, CalloutHeader, CalloutTitle } from '@quiver/core-ui/components/ui/callout'
import { SignatureCard } from '@quiver/core-ui/components/ui/metric-card'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type {
  VcpPlanDetailResponse,
  VcpPlanLeverOpportunity,
  VcpPlanProjectResponse,
} from '@quiver/types'
import {
  AlertTriangle,
  ArrowRight,
  Lightbulb,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type PlanCompareChartMode = 'cumRev' | 'revenue' | 'DB'

export type PlanSuggestedAction = {
  id: string
  tone: 'positive' | 'caution' | 'info'
  title: string
  detail: string
  href?: string
  linkLabel?: string
}

/** Month-by-month plan rollup: Baseline model vs active Plan path. */
export function aggregatePlanCompareSeries(projection: VcpPlanProjectResponse): Array<{
  month: number
  baselineCum: number
  planCum: number
  baselineMonthly: number
  planMonthly: number
  baselineDB: number
  planDB: number
}> {
  const units = projection.units.filter(
    (u) => u.sim.series.length > 0 || u.baselineSim.series.length > 0,
  )
  if (units.length === 0) return []

  const len = Math.max(
    ...units.map((u) => Math.max(u.sim.series.length, u.baselineSim.series.length)),
  )
  const rows: Array<{
    month: number
    baselineCum: number
    planCum: number
    baselineMonthly: number
    planMonthly: number
    baselineDB: number
    planDB: number
  }> = []
  for (let i = 0; i < len; i++) {
    let baselineCum = 0
    let planCum = 0
    let baselineMonthly = 0
    let planMonthly = 0
    let baselineDB = 0
    let planDB = 0
    for (const u of units) {
      const basePt = u.baselineSim.series[i]
      const planPt = u.sim.series[i]
      baselineCum += basePt?.cumRev ?? 0
      planCum += planPt?.cumRev ?? 0
      baselineMonthly += basePt?.revenue ?? 0
      planMonthly += planPt?.revenue ?? 0
      baselineDB += basePt?.DB ?? 0
      planDB += planPt?.DB ?? 0
    }
    rows.push({
      month: i + 1,
      baselineCum,
      planCum,
      baselineMonthly,
      planMonthly,
      baselineDB,
      planDB,
    })
  }
  return rows
}

export function buildPlanSuggestedActions(
  plan: VcpPlanDetailResponse,
  projection: VcpPlanProjectResponse,
): PlanSuggestedAction[] {
  const actions: PlanSuggestedAction[] = []
  const units = projection.units
  const tornadoPct = projection.tornadoPct

  for (const lever of projection.planTopLevers.slice(0, 2)) {
    actions.push({
      id: `plan-lever-${lever.key}`,
      tone: 'positive',
      title: `${lever.label} is a top plan lever`,
      detail: `+${tornadoPct}% move is worth ~${fmt$k(lever.impact)} cum. $ plan-wide (effort-adjusted ${fmt$k(lever.adjusted)}; difficulty ${lever.diff}/5).`,
    })
  }

  // Best site-specific lever: highest adjusted impact among unit top levers.
  let bestSite: {
    unitSlug: string
    label: string
    lever: (typeof units)[number]['topLevers'][number]
  } | null = null
  for (const u of units) {
    const lever = u.topLevers[0]
    if (lever == null || lever.adjusted <= 0) continue
    if (bestSite == null || lever.adjusted > bestSite.lever.adjusted) {
      bestSite = { unitSlug: u.unitSlug, label: u.label, lever }
    }
  }
  if (bestSite != null) {
    const alreadyPlanWide = projection.planTopLevers.some((l) => l.key === bestSite!.lever.key)
    actions.push({
      id: `site-lever-${bestSite.unitSlug}-${bestSite.lever.key}`,
      tone: 'info',
      title: `${bestSite.label}: prioritize ${bestSite.lever.label}`,
      detail: alreadyPlanWide
        ? `Largest site opportunity — ~${fmt$k(bestSite.lever.impact)} cum. $ at +${tornadoPct}% (effort-adjusted ${fmt$k(bestSite.lever.adjusted)}).`
        : `Best effort-adjusted lever here — ~${fmt$k(bestSite.lever.impact)} cum. $ at +${tornadoPct}%.`,
      href: `/vcp?planSlug=${encodeURIComponent(plan.slug)}&unitSlug=${encodeURIComponent(bestSite.unitSlug)}`,
      linkLabel: `Model ${bestSite.label}`,
    })
  }

  const shrinking = units
    .filter((u) => isDbShrinking(u.sim))
    .sort((a, b) => a.sim.finalDB - dbNowFromSim(a.sim) - (b.sim.finalDB - dbNowFromSim(b.sim)))
  if (shrinking.length > 0) {
    const top = shrinking[0]!
    const topLever = top.topLevers[0]
    actions.push({
      id: 'shrinking-sites',
      tone: 'caution',
      title:
        shrinking.length === 1
          ? `${top.label} is shrinking`
          : `${shrinking.length} sites are shrinking`,
      detail:
        topLever != null
          ? `Biggest lever at ${top.label}: ${topLever.label} (~${fmt$k(topLever.impact)} cum. $ at +${tornadoPct}%).`
          : `Open ${top.label} in Calculator and stress-test levers or pick a stronger goal scenario.`,
      href: `/vcp?planSlug=${encodeURIComponent(plan.slug)}&unitSlug=${encodeURIComponent(top.unitSlug)}`,
      linkLabel: `Edit ${top.label}`,
    })
  }

  if (actions.length === 0) {
    actions.push({
      id: 'no-actions',
      tone: 'info',
      title: 'No high-priority moves yet',
      detail:
        'Add sites and goal scenarios, then re-run projection to surface lever opportunities.',
    })
  }

  return actions.slice(0, 5)
}

const compareConfig = {
  baseline: { label: 'Baseline', color: 'var(--muted-foreground)' },
  plan: { label: 'Plan', color: 'var(--color-forest-700)' },
} satisfies ChartConfig

export type VcpPlanProjectionDashboardProps = {
  plan: VcpPlanDetailResponse
  projection: VcpPlanProjectResponse
}

export function VcpPlanProjectionDashboard({ plan, projection }: VcpPlanProjectionDashboardProps) {
  const total = projection.planTotal
  const baseline = projection.planBaseline
  const [chartMode, setChartMode] = useState<PlanCompareChartMode>('cumRev')
  const series = useMemo(() => aggregatePlanCompareSeries(projection), [projection])
  const actions = useMemo(() => buildPlanSuggestedActions(plan, projection), [plan, projection])
  const drivers = useMemo(() => rollupPlanDrivers(plan, projection), [plan, projection])

  const cumLift = total.cumRev - baseline.cumRev
  const annualLift = total.finalAnnual - baseline.finalAnnual
  const monthlyLift = total.finalMonthly - baseline.finalMonthly
  const revPerHourAvg = averageRevPerHour(projection)

  const siteBars = useMemo(() => {
    return [...projection.units]
      .sort((a, b) => b.sim.cumRev - a.sim.cumRev)
      .slice(0, 5)
      .map((u) => ({
        name: u.label,
        cumRev: u.sim.cumRev,
        slug: u.unitSlug,
      }))
  }, [projection.units])

  const { dbNow: patientsNow, finalDB: patientsHorizon } = sumUnitDbTotals(projection.units)
  const dbGrowingCount = projection.units.filter((u) => isDbGrowing(u.sim)).length
  const dbShrinkingCount = projection.units.filter((u) => isDbShrinking(u.sim)).length
  const dbFlatCount = Math.max(0, total.unitCount - dbGrowingCount - dbShrinkingCount)
  const utilSummary = useMemo(() => summarizePlanUtilization(projection), [projection])
  const topLevers = projection.planTopLevers.slice(0, 5)

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.3fr)_minmax(0,0.9fr)_minmax(0,0.9fr)]">
        <PlanRevenueCard
          cumRev={total.cumRev}
          cumLift={cumLift}
          revPerHour={revPerHourAvg}
          horizonMonths={projection.projectionMonths}
        />
        <HorizonKpi
          planAnnual={total.finalAnnual}
          baselineAnnual={baseline.finalAnnual}
          planMonthly={total.finalMonthly}
          baselineMonthly={baseline.finalMonthly}
          annualDelta={annualLift}
          monthlyDelta={monthlyLift}
          horizonMonths={projection.projectionMonths}
        />
        <DatabaseTrajectoryCard
          patientsNow={patientsNow}
          patientsHorizon={patientsHorizon}
          growing={dbGrowingCount}
          shrinking={dbShrinkingCount}
          flat={dbFlatCount}
          total={total.unitCount}
          horizonMonths={projection.projectionMonths}
        />
        <UtilizationCard
          utilNow={utilSummary.utilNow}
          utilHorizon={utilSummary.utilHorizon}
          above={utilSummary.above}
          below={utilSummary.below}
          siteCount={total.unitCount}
          horizonMonths={projection.projectionMonths}
          target={UTIL_TARGET}
          band={UTIL_OUTLIER_BAND}
        />
      </div>

      <DriversRow drivers={drivers} horizonMonths={projection.projectionMonths} />

      <div className="grid gap-4 lg:grid-cols-3">
        <PlanCompareChart
          series={series}
          chartMode={chartMode}
          onChartModeChange={setChartMode}
          horizonMonths={projection.projectionMonths}
        />

        <div className="flex min-w-0 flex-col gap-3">
          <TopLeversPanel levers={topLevers} tornadoPct={projection.tornadoPct} />
          <SiteContributionList sites={siteBars} />
        </div>

        <Callout className="min-w-0">
          <CalloutHeader>
            <Lightbulb aria-hidden />
            <CalloutTitle>Suggested actions</CalloutTitle>
          </CalloutHeader>
          {actions.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Looking solid — no automatic suggestions for this breakout.
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {actions.map((a) => (
                <li key={a.id} className="flex gap-2">
                  <ActionIcon tone={a.tone} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium leading-snug">{a.title}</div>
                    <p className="text-muted-foreground mt-0.5 text-xs leading-snug">{a.detail}</p>
                    {a.href != null ? (
                      <Link
                        to={a.href}
                        className="text-foreground mt-1 inline-flex items-center gap-0.5 text-xs font-medium underline-offset-2 hover:underline"
                      >
                        {a.linkLabel ?? 'Open'}
                        <ArrowRight className="size-3" aria-hidden />
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Callout>
      </div>
    </div>
  )
}

function averageRevPerHour(projection: VcpPlanProjectResponse): number | null {
  const withRate = projection.units.filter((u) => u.sim.revPerHourNow > 0)
  if (withRate.length === 0) return null
  const weightSum = withRate.reduce((s, u) => s + Math.max(u.sim.annualNow, 1), 0)
  if (weightSum <= 0) return null
  return (
    withRate.reduce((s, u) => s + u.sim.revPerHourNow * Math.max(u.sim.annualNow, 1), 0) / weightSum
  )
}

/** Target utilization; outliers are sites more than `UTIL_OUTLIER_BAND` away. */
const UTIL_TARGET = 0.8
const UTIL_OUTLIER_BAND = 0.1

function availableHoursFromSim(sim: VcpPlanProjectResponse['units'][number]['sim']): number {
  if (sim.utilNow > 1e-9) return sim.usedHoursResolved / sim.utilNow
  return 0
}

function hoursWeightedUtil(
  units: VcpPlanProjectResponse['units'],
  pick: 'now' | 'horizon',
): number | null {
  let used = 0
  let avail = 0
  for (const u of units) {
    const hours = availableHoursFromSim(u.sim)
    if (hours <= 0) continue
    const util = pick === 'now' ? u.sim.utilNow : u.sim.finalUtil
    used += util * hours
    avail += hours
  }
  if (avail <= 0) return null
  return used / avail
}

function summarizePlanUtilization(projection: VcpPlanProjectResponse): {
  utilNow: number | null
  utilHorizon: number | null
  above: number
  below: number
} {
  const low = UTIL_TARGET - UTIL_OUTLIER_BAND
  const high = UTIL_TARGET + UTIL_OUTLIER_BAND
  let above = 0
  let below = 0
  for (const u of projection.units) {
    const util = u.sim.finalUtil
    if (util > high) above += 1
    else if (util < low) below += 1
  }
  return {
    utilNow: hoursWeightedUtil(projection.units, 'now'),
    utilHorizon: hoursWeightedUtil(projection.units, 'horizon'),
    above,
    below,
  }
}

function deltaTone(delta: number): 'up' | 'down' | 'flat' {
  if (Math.abs(delta) < 1) return 'flat'
  return delta > 0 ? 'up' : 'down'
}

function toneClass(tone: 'up' | 'down' | 'flat'): string {
  if (tone === 'up') return 'text-forest'
  if (tone === 'down') return 'text-destructive'
  return 'text-muted-foreground'
}

const stackConfig = {
  baseline: { label: 'Baseline', color: 'var(--muted-foreground)' },
  lift: { label: 'Plan lift', color: 'var(--color-forest-700)' },
} satisfies ChartConfig

function PlanCompareChart({
  series,
  chartMode,
  onChartModeChange,
  horizonMonths,
}: {
  series: ReturnType<typeof aggregatePlanCompareSeries>
  chartMode: PlanCompareChartMode
  onChartModeChange: (mode: PlanCompareChartMode) => void
  horizonMonths: number
}) {
  const data = useMemo(() => {
    return series.map((r) => {
      if (chartMode === 'cumRev') {
        return { month: r.month, baseline: r.baselineCum, plan: r.planCum }
      }
      if (chartMode === 'revenue') {
        return { month: r.month, baseline: r.baselineMonthly, plan: r.planMonthly }
      }
      return { month: r.month, baseline: r.baselineDB, plan: r.planDB }
    })
  }, [series, chartMode])

  const stacked = chartMode === 'revenue'
  const canStack = stacked && data.length > 0 && data.every((d) => d.plan + 1 >= d.baseline)
  const chartData = canStack
    ? data.map((d) => ({
        month: d.month,
        baseline: d.baseline,
        lift: d.plan - d.baseline,
        plan: d.plan,
      }))
    : data
  const config = canStack ? stackConfig : compareConfig
  const isDb = chartMode === 'DB'

  return (
    <div className="border-border/80 flex min-w-0 flex-col gap-3 rounded-xl border p-3">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="text-sm font-semibold tracking-tight">Projection over time</h3>
          <span className="text-muted-foreground text-xs">
            Baseline vs Plan · {horizonMonths} mo
          </span>
        </div>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          className="w-full justify-stretch *:flex-1"
          value={chartMode}
          onValueChange={(v) => {
            if (v === 'cumRev' || v === 'revenue' || v === 'DB') onChartModeChange(v)
          }}
        >
          <ToggleGroupItem value="cumRev">Cum. $</ToggleGroupItem>
          <ToggleGroupItem value="revenue">Monthly $</ToggleGroupItem>
          <ToggleGroupItem value="DB">Database</ToggleGroupItem>
        </ToggleGroup>
      </div>
      {data.length === 0 ? (
        <p className="text-muted-foreground py-10 text-center text-sm">No series to chart yet.</p>
      ) : (
        <ChartContainer config={config} className="aspect-auto h-[258px] w-full">
          <AreaChart data={chartData} margin={{ left: 4, right: 8, top: 8, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tickMargin={6}
              tickFormatter={(m) => `M${m}`}
              interval="preserveStartEnd"
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={isDb ? 48 : 44}
              tickFormatter={(v) =>
                isDb ? Math.round(Number(v)).toLocaleString() : fmt$k(Number(v))
              }
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => {
                    const m = payload?.[0]?.payload?.month
                    return m != null ? `Month ${m}` : ''
                  }}
                  formatter={(value) => {
                    const n = Number(value)
                    return isDb ? `${Math.round(n).toLocaleString()} patients` : fmt$(n)
                  }}
                />
              }
            />
            <ChartLegend content={<ChartLegendContent />} />
            {canStack ? (
              <>
                <Area
                  type="monotone"
                  dataKey="baseline"
                  stackId="monthly"
                  stroke="var(--color-baseline)"
                  fill="var(--color-baseline)"
                  fillOpacity={0.2}
                  strokeWidth={1.5}
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="lift"
                  stackId="monthly"
                  stroke="var(--color-lift)"
                  fill="var(--color-lift)"
                  fillOpacity={0.35}
                  strokeWidth={1.75}
                  isAnimationActive={false}
                />
              </>
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="baseline"
                  stroke="var(--color-baseline)"
                  fill="var(--color-baseline)"
                  fillOpacity={0.06}
                  strokeWidth={1.75}
                  strokeDasharray="4 3"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey="plan"
                  stroke="var(--color-plan)"
                  fill="var(--color-plan)"
                  fillOpacity={0.14}
                  strokeWidth={2.25}
                  isAnimationActive={false}
                />
              </>
            )}
          </AreaChart>
        </ChartContainer>
      )}
    </div>
  )
}

function PlanRevenueCard({
  cumRev,
  cumLift,
  revPerHour,
  horizonMonths,
}: {
  cumRev: number
  cumLift: number
  revPerHour: number | null
  horizonMonths: number
}) {
  const liftTone = deltaTone(cumLift)

  return (
    <SignatureCard
      variant="gold"
      className="h-full"
      contentClassName="flex h-full flex-col px-3.5 pb-3.5"
    >
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        Plan revenue
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col justify-start gap-3">
        <div>
          <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
            Cumulative
          </div>
          <div className="text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
            {fmt$k(cumRev)}
          </div>
          <div className={`mt-1 text-xs tabular-nums ${toneClass(liftTone)}`}>
            {Math.abs(cumLift) < 1
              ? `Same as Baseline · ${horizonMonths} mo`
              : `${cumLift > 0 ? '+' : ''}${fmt$k(cumLift)} vs Baseline`}
          </div>
        </div>
        <div>
          <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
            Avg $/hour
          </div>
          <div className="text-foreground/90 mt-0.5 text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
            {revPerHour != null ? fmt$(revPerHour) : '—'}
          </div>
        </div>
      </div>
    </SignatureCard>
  )
}

function HorizonKpi({
  planAnnual,
  baselineAnnual,
  planMonthly,
  baselineMonthly,
  annualDelta,
  monthlyDelta,
  horizonMonths,
}: {
  planAnnual: number
  baselineAnnual: number
  planMonthly: number
  baselineMonthly: number
  annualDelta: number
  monthlyDelta: number
  horizonMonths: number
}) {
  const tone = deltaTone(annualDelta)
  const pctChange =
    baselineAnnual !== 0 ? annualDelta / Math.abs(baselineAnnual) : annualDelta === 0 ? 0 : 1
  const pctLabel = `${Math.round(Math.abs(pctChange) * 100)}%`
  const detail =
    tone === 'flat'
      ? `No run-rate change at month ${horizonMonths}. Activate site scenarios to model lift.`
      : tone === 'up'
        ? `Plan raises annual run-rate by ${fmt$(annualDelta)} (${fmt$(monthlyDelta)} monthly) by the end of the ${horizonMonths}-month horizon.`
        : `Plan finishes ${fmt$(Math.abs(annualDelta))} below Baseline annually (${fmt$(Math.abs(monthlyDelta))} monthly) at month ${horizonMonths}.`

  return (
    <SignatureCard
      variant="forest"
      className="h-full"
      contentClassName="flex h-full flex-col px-3.5 pb-3.5"
    >
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        Run Rate at {horizonMonths} Month Horizon
      </div>
      <div className="mt-3 flex min-h-0 flex-1 items-start gap-4">
        <div className="flex min-w-0 shrink-0 flex-col justify-start gap-3">
          <div>
            <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
              Plan
            </div>
            <div className="text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
              {fmt$(planAnnual)}
            </div>
            <div className="text-muted-foreground mt-0.5 text-xs tabular-nums">
              {fmt$(planMonthly)} <span className="uppercase tracking-wide">monthly</span>
            </div>
          </div>
          <div>
            <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
              Baseline
            </div>
            <div className="text-muted-foreground mt-0.5 text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
              {fmt$(baselineAnnual)}
            </div>
            <div className="text-muted-foreground/80 mt-0.5 text-[11px] tabular-nums">
              {fmt$(baselineMonthly)} <span className="uppercase tracking-wide">monthly</span>
            </div>
          </div>
        </div>

        <div
          className={`border-border/70 flex min-w-0 flex-1 flex-col justify-start border-l pl-4 ${toneClass(tone)}`}
        >
          <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
            Change
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
            {tone === 'up' ? (
              <TrendingUp className="size-6 shrink-0" aria-hidden />
            ) : tone === 'down' ? (
              <TrendingDown className="size-6 shrink-0" aria-hidden />
            ) : null}
            <span>{tone === 'flat' ? 'No lift' : `${annualDelta > 0 ? '+' : '−'}${pctLabel}`}</span>
          </div>
          <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">{detail}</p>
        </div>
      </div>
    </SignatureCard>
  )
}

function DatabaseTrajectoryCard({
  patientsNow,
  patientsHorizon,
  growing,
  shrinking,
  flat,
  total,
  horizonMonths,
}: {
  patientsNow: number
  patientsHorizon: number
  growing: number
  shrinking: number
  flat: number
  total: number
  horizonMonths: number
}) {
  const patientDelta = patientsHorizon - patientsNow
  const tone = deltaTone(patientDelta)
  const pctChange =
    patientsNow !== 0 ? patientDelta / Math.abs(patientsNow) : patientDelta === 0 ? 0 : 1
  const pctLabel = `${Math.round(Math.abs(pctChange) * 100)}%`
  const siteLean = growing > shrinking ? 'up' : shrinking > growing ? 'down' : ('flat' as const)

  const detail =
    total === 0
      ? 'No sites in this plan yet.'
      : tone === 'flat'
        ? `Active database is unchanged at month ${horizonMonths}.`
        : tone === 'up'
          ? `Active database grows by ${Math.round(patientDelta).toLocaleString()} patients by month ${horizonMonths}.`
          : `Active database falls by ${Math.round(Math.abs(patientDelta)).toLocaleString()} patients by month ${horizonMonths}.`

  const siteDetail =
    total === 0
      ? null
      : siteLean === 'up'
        ? `${growing} growing · ${shrinking} shrinking`
        : siteLean === 'down'
          ? `${shrinking} shrinking · ${growing} growing — review those scenarios`
          : flat === total
            ? 'All sites flat over the horizon'
            : `${growing} growing · ${shrinking} shrinking · balanced`

  return (
    <SignatureCard
      variant="nightfall"
      className="h-full"
      contentClassName="flex h-full flex-col px-3.5 pb-3.5"
    >
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        Database Trajectory
      </div>
      <div className="mt-3 flex min-h-0 flex-1 items-start gap-4">
        <div className="flex min-w-0 shrink-0 flex-col justify-start gap-3">
          <div>
            <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
              Horizon
            </div>
            <div className="text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
              {Math.round(patientsHorizon).toLocaleString()}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
              Baseline
            </div>
            <div className="text-muted-foreground mt-0.5 text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
              {Math.round(patientsNow).toLocaleString()}
            </div>
          </div>
        </div>

        <div
          className={`border-border/70 flex min-w-0 flex-1 flex-col justify-start border-l pl-4 ${toneClass(tone)}`}
        >
          <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
            Change
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
            {tone === 'up' ? (
              <TrendingUp className="size-6 shrink-0" aria-hidden />
            ) : tone === 'down' ? (
              <TrendingDown className="size-6 shrink-0" aria-hidden />
            ) : null}
            <span>{tone === 'flat' ? 'Flat' : `${patientDelta > 0 ? '+' : '−'}${pctLabel}`}</span>
          </div>
          <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">{detail}</p>
          {siteDetail != null ? (
            <p className={`mt-1 text-[11px] leading-snug ${toneClass(siteLean)}`}>{siteDetail}</p>
          ) : null}
        </div>
      </div>
    </SignatureCard>
  )
}

function UtilizationCard({
  utilNow,
  utilHorizon,
  above,
  below,
  siteCount,
  horizonMonths,
  target,
  band,
}: {
  utilNow: number | null
  utilHorizon: number | null
  above: number
  below: number
  siteCount: number
  horizonMonths: number
  target: number
  band: number
}) {
  const outliers = above + below
  const deltaFromTarget =
    utilHorizon != null ? utilHorizon - target : utilNow != null ? utilNow - target : 0
  const tone =
    utilHorizon == null && utilNow == null
      ? ('flat' as const)
      : Math.abs(deltaFromTarget) < 0.02
        ? ('flat' as const)
        : deltaFromTarget > 0
          ? ('up' as const)
          : ('down' as const)
  const lowPct = Math.round((target - band) * 100)
  const highPct = Math.round((target + band) * 100)

  return (
    <SignatureCard
      variant={outliers > 0 ? 'danger' : 'forest'}
      className="h-full"
      contentClassName="flex h-full flex-col px-3.5 pb-3.5"
    >
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        Utilization
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col justify-start gap-3">
        <div>
          <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
            Average
          </div>
          <div
            className={`mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl ${toneClass(tone)}`}
          >
            {utilHorizon != null ? pct(utilHorizon) : '—'}
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs leading-snug">
            Hours-weighted at mo {horizonMonths}
            {utilNow != null ? ` · ${pct(utilNow)} now` : ''}
          </div>
          <div className="text-muted-foreground mt-0.5 text-[11px]">Target {pct(target)}</div>
        </div>

        <div>
          <div className="flex items-baseline gap-2">
            <span
              className={`text-lg font-semibold tabular-nums tracking-tight sm:text-xl ${
                outliers > 0 ? 'text-warning' : 'text-muted-foreground'
              }`}
            >
              {outliers}
            </span>
            <span className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
              Outliers
            </span>
          </div>
          <p className="text-muted-foreground mt-0.5 text-[11px] leading-snug">
            {siteCount === 0
              ? 'No sites in this plan yet.'
              : outliers === 0
                ? `All sites within ${lowPct}–${highPct}% (±${Math.round(band * 100)}pp of ${pct(target)}).`
                : `${above} above ${highPct}% · ${below} below ${lowPct}%`}
          </p>
        </div>
      </div>
    </SignatureCard>
  )
}

function SiteContributionList({
  sites,
}: {
  sites: Array<{ name: string; cumRev: number; slug: string }>
}) {
  const max = Math.max(...sites.map((s) => s.cumRev), 1)

  return (
    <div className="border-border/80 flex min-w-0 flex-col gap-2.5 rounded-xl border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">Site contribution</h3>
        <span className="text-muted-foreground text-xs">Cum. $ · top {sites.length || 0}</span>
      </div>
      {sites.length === 0 ? (
        <p className="text-muted-foreground text-sm">No sites yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sites.map((s) => (
            <li key={s.slug} className="min-w-0">
              <div className="mb-0.5 flex items-baseline justify-between gap-2 text-xs">
                <span className="truncate font-medium">{s.name}</span>
                <span className="text-muted-foreground shrink-0 tabular-nums">
                  {fmt$k(s.cumRev)}
                </span>
              </div>
              <div className="bg-muted h-1.5 overflow-hidden rounded-full">
                <div
                  className="bg-foreground/80 h-full rounded-full"
                  style={{ width: `${Math.max(4, (s.cumRev / max) * 100)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function fmtRatePct(v: number | null): string {
  if (v == null) return '—'
  return `${Math.round(v)}%`
}

function fmtInt(v: number): string {
  return Math.round(v).toLocaleString()
}

function rateDeltaHint(
  plan: number | null,
  baseline: number | null,
  opts?: { money?: boolean; pp?: boolean },
): string | null {
  if (plan == null || baseline == null) return null
  const d = plan - baseline
  if (Math.abs(d) < (opts?.money ? 1 : 0.05)) return null
  if (opts?.money) return `${d > 0 ? '+' : ''}${fmt$(d)} vs base`
  if (opts?.pp) return `${d > 0 ? '+' : ''}${d.toFixed(1)}pp vs base`
  return `${d > 0 ? '+' : ''}${Math.round(d)}pp vs base`
}

const mixConfig = {
  private: { label: 'Private', color: 'var(--muted-foreground)' },
  tpa: { label: 'TPA', color: 'var(--color-forest-700, var(--foreground))' },
} satisfies ChartConfig

/** Compact private vs TPA donut. */
function MixDonut({
  privateShare,
  centerLabel,
  className,
  size = 'md',
}: {
  /** 0–1 private share; remainder is TPA. */
  privateShare: number
  centerLabel?: string
  className?: string
  size?: 'md' | 'lg'
}) {
  const priv = Math.max(0, Math.min(1, privateShare))
  const tpa = 1 - priv
  const data = [
    { key: 'private', value: Math.max(priv, 0.0001) },
    { key: 'tpa', value: Math.max(tpa, 0.0001) },
  ]
  const box = size === 'lg' ? 'size-[96px]' : 'size-[80px]'
  const inner = size === 'lg' ? 30 : 24
  const outer = size === 'lg' ? 44 : 36
  return (
    <div className={cn('relative shrink-0', box, className)}>
      <ChartContainer config={mixConfig} className="aspect-square size-full">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="key"
            innerRadius={inner}
            outerRadius={outer}
            strokeWidth={0}
            isAnimationActive={false}
          >
            <Cell fill="var(--color-private)" />
            <Cell fill="var(--color-tpa)" />
          </Pie>
        </PieChart>
      </ChartContainer>
      {centerLabel != null ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span
            className={cn(
              'text-foreground font-semibold tabular-nums',
              size === 'lg' ? 'text-sm' : 'text-xs',
            )}
          >
            {centerLabel}
          </span>
        </div>
      ) : null}
    </div>
  )
}

function MixLegend({ privateLabel, tpaLabel }: { privateLabel: string; tpaLabel: string }) {
  return (
    <div className="text-muted-foreground flex flex-col gap-0.5 text-[11px] tabular-nums">
      <span className="inline-flex items-center gap-1.5">
        <span className="bg-muted-foreground size-1.5 shrink-0 rounded-full" aria-hidden />
        {privateLabel}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span
          className="size-1.5 shrink-0 rounded-full bg-[var(--color-forest-700,var(--foreground))]"
          aria-hidden
        />
        {tpaLabel}
      </span>
    </div>
  )
}

function DriverPanel({
  title,
  children,
  alert = false,
}: {
  title: string
  children: ReactNode
  alert?: boolean
}) {
  return (
    <div
      className={cn(
        'border-border/80 flex min-w-0 flex-col gap-3 rounded-xl border p-3',
        alert && 'border-destructive bg-destructive/5',
      )}
    >
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        {title}
      </div>
      {children}
    </div>
  )
}

function StatPair({
  label,
  value,
  hint,
  tpaLabel,
  tpaValue,
}: {
  label: string
  value: string
  hint?: string | null
  /** Subtle companion line for the TPA counterpart. */
  tpaLabel?: string
  tpaValue?: string | null
}) {
  return (
    <div className="min-w-0">
      <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
        {label}
      </div>
      <div className="text-foreground mt-0.5 text-lg font-semibold tabular-nums tracking-tight">
        {value}
      </div>
      {tpaValue != null && tpaValue.length > 0 ? (
        <div className="text-muted-foreground/80 mt-0.5 text-[11px] tabular-nums leading-snug">
          {tpaLabel != null ? `${tpaLabel} ` : null}
          {tpaValue}
        </div>
      ) : null}
      {hint != null && hint.length > 0 ? (
        <div className="text-muted-foreground mt-0.5 text-[11px] leading-snug">{hint}</div>
      ) : null}
    </div>
  )
}

function DriversRow({
  drivers,
  horizonMonths,
}: {
  drivers: PlanDriverRollup
  horizonMonths: number
}) {
  const wasteAlert = drivers.wasteNow > 0.5
  const demandTotal = drivers.availNewResolved + drivers.tpaNewResolved
  const demandPrivShare = demandTotal > 0 ? drivers.availNewResolved / demandTotal : 1

  const haidStart = drivers.haidStartAnnual
  const haidEnd = drivers.haidEndAnnual
  const haidDelta = haidEnd.total - haidStart.total
  const haidTone = deltaTone(haidDelta)
  const haidPct =
    haidStart.total > 0 ? haidDelta / Math.abs(haidStart.total) : haidDelta === 0 ? 0 : 1
  const haidPrivShare = haidEnd.total > 0 ? haidEnd.priv / haidEnd.total : 1
  const tpaRev = drivers.tpaRevShareNow ?? 0

  const closeDelta = rateDeltaHint(drivers.planRates.closeRate, drivers.baselineRates.closeRate)
  const atpDelta = rateDeltaHint(drivers.planRates.atp, drivers.baselineRates.atp, {
    money: true,
  })
  const repurchaseDelta = rateDeltaHint(
    drivers.planRates.repurchaseRate,
    drivers.baselineRates.repurchaseRate,
    { pp: true },
  )
  const declineDelta = rateDeltaHint(
    drivers.planRates.declineRate,
    drivers.baselineRates.declineRate,
  )

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <DriverPanel title="New demand / mo" alert={wasteAlert}>
        <div className="flex items-center gap-3">
          <MixDonut privateShare={demandPrivShare} centerLabel={pct(demandPrivShare)} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div>
              <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
                Private share · {fmtInt(demandTotal)} total
              </div>
              <MixLegend
                privateLabel={`${fmtInt(drivers.availNewResolved)} private`}
                tpaLabel={`${fmtInt(drivers.tpaNewResolved)} TPA`}
              />
            </div>
            <div
              className={cn(
                'rounded-lg px-2.5 py-1.5 text-xs leading-snug',
                wasteAlert
                  ? 'bg-destructive/10 text-destructive'
                  : 'bg-muted/60 text-muted-foreground',
              )}
            >
              {wasteAlert
                ? `${fmtInt(drivers.wasteNow)} wasted / mo · ${fmtInt(drivers.wastePrivNow)} priv · ${fmtInt(drivers.wasteTpaNow)} TPA`
                : 'No wasted opportunities — demand fits capacity'}
            </div>
          </div>
        </div>
      </DriverPanel>

      <DriverPanel title="HAID units / yr">
        <div className="flex items-center gap-3">
          <MixDonut privateShare={haidPrivShare} centerLabel={pct(haidPrivShare)} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div>
              <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
                Start → mo {horizonMonths}
              </div>
              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-foreground text-xl font-semibold tabular-nums tracking-tight">
                  {fmtInt(haidStart.total)}
                  <span className="text-muted-foreground mx-1 text-base font-normal">→</span>
                  {fmtInt(haidEnd.total)}
                </span>
                <span className={cn('text-sm font-semibold tabular-nums', toneClass(haidTone))}>
                  {haidTone === 'flat' ? (
                    'Flat'
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      {haidTone === 'up' ? (
                        <TrendingUp className="size-3.5" aria-hidden />
                      ) : (
                        <TrendingDown className="size-3.5" aria-hidden />
                      )}
                      {haidDelta > 0 ? '+' : '−'}
                      {Math.round(Math.abs(haidPct) * 100)}%
                    </span>
                  )}
                </span>
              </div>
            </div>
            <MixLegend
              privateLabel={`${fmtInt(haidEnd.priv)} private`}
              tpaLabel={`${fmtInt(haidEnd.tpa)} TPA`}
            />
          </div>
        </div>
      </DriverPanel>

      <DriverPanel title="Revenue mix">
        <div className="flex items-center gap-3">
          <MixDonut privateShare={1 - tpaRev} centerLabel={pct(1 - tpaRev)} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div>
              <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
                Private share of revenue
              </div>
              <MixLegend
                privateLabel={`${pct(1 - tpaRev)} private`}
                tpaLabel={`${pct(tpaRev)} TPA`}
              />
            </div>
            <p className="text-muted-foreground text-[11px] leading-snug">
              Monthly revenue mix now
            </p>
          </div>
        </div>
      </DriverPanel>

      <DriverPanel title="Conversion & retention">
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          <StatPair
            label="Close rate"
            value={fmtRatePct(drivers.planRates.closeRate)}
            hint={closeDelta}
            tpaLabel="TPA"
            tpaValue={drivers.anyTpaEnabled ? fmtRatePct(drivers.planRates.tpaCloseRate) : null}
          />
          <StatPair
            label="ATP"
            value={drivers.planRates.atp != null ? fmt$(drivers.planRates.atp) : '—'}
            hint={atpDelta}
            tpaLabel="TPA fit"
            tpaValue={drivers.anyTpaEnabled ? fmt$(drivers.planRates.tpaFitFee ?? 0) : null}
          />
          <StatPair
            label="Repurchase"
            value={
              drivers.planRates.repurchaseRate != null
                ? `${drivers.planRates.repurchaseRate.toFixed(1)}%`
                : '—'
            }
            hint={repurchaseDelta}
          />
          <StatPair
            label={drivers.planRates.declineIsAnnual ? 'Decline / yr' : 'Decline / mo'}
            value={fmtRatePct(drivers.planRates.declineRate)}
            hint={declineDelta}
          />
        </div>
      </DriverPanel>
    </div>
  )
}

const DIFFICULTY_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Very easy',
  2: 'Easy',
  3: 'Moderate',
  4: 'Hard',
  5: 'Very hard',
}

function clampDifficulty(diff: number): 1 | 2 | 3 | 4 | 5 {
  const n = Math.round(diff)
  if (n <= 1) return 1
  if (n >= 5) return 5
  return n as 2 | 3 | 4
}

function TopLeversPanel({
  levers,
  tornadoPct,
}: {
  levers: VcpPlanLeverOpportunity[]
  tornadoPct: number
}) {
  return (
    <TooltipProvider>
      <div className="border-border/80 flex min-w-0 flex-col gap-2.5 rounded-xl border p-3">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold tracking-tight">Top levers</h3>
          <span className="text-muted-foreground text-xs">+{tornadoPct}% · effort-adj.</span>
        </div>
        {levers.length === 0 ? (
          <p className="text-muted-foreground text-sm">No lever opportunities yet.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {levers.map((lever) => (
              <li
                key={lever.key}
                className="flex items-center justify-between gap-2 text-xs leading-snug"
              >
                <span className="min-w-0 truncate font-medium">{lever.label}</span>
                <span className="text-muted-foreground flex shrink-0 items-center gap-1.5 tabular-nums">
                  {fmt$k(lever.impact)}
                  <ArchimedesDifficultyBadge
                    difficulty={clampDifficulty(lever.diff)}
                    labels={DIFFICULTY_LABELS}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </TooltipProvider>
  )
}

function ActionIcon({ tone }: { tone: PlanSuggestedAction['tone'] }) {
  if (tone === 'positive') {
    return <Sparkles className="text-forest mt-0.5 size-3.5 shrink-0" aria-hidden />
  }
  if (tone === 'caution') {
    return <AlertTriangle className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
  }
  return <Lightbulb className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden />
}
