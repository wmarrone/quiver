import { fmt$, fmt$k, pct } from '@/components/archimedes/format'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from '@quiver/core-ui/components/charts'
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
import type { VcpPlanDetailResponse, VcpPlanProjectResponse } from '@quiver/types'
import {
  AlertTriangle,
  ArrowRight,
  Lightbulb,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'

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
  }> = []
  for (let i = 0; i < len; i++) {
    let baselineCum = 0
    let planCum = 0
    let baselineMonthly = 0
    let planMonthly = 0
    for (const u of units) {
      const basePt = u.baselineSim.series[i]
      const planPt = u.sim.series[i]
      baselineCum += basePt?.cumRev ?? 0
      planCum += planPt?.cumRev ?? 0
      baselineMonthly += basePt?.revenue ?? 0
      planMonthly += planPt?.revenue ?? 0
    }
    rows.push({ month: i + 1, baselineCum, planCum, baselineMonthly, planMonthly })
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
    .filter((u) => u.sim.finalAnnual < u.sim.annualNow - 1)
    .sort((a, b) => a.sim.finalAnnual - a.sim.annualNow - (b.sim.finalAnnual - b.sim.annualNow))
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
  const series = useMemo(() => aggregatePlanCompareSeries(projection), [projection])
  const cumSeries = useMemo(
    () => series.map((r) => ({ month: r.month, baseline: r.baselineCum, plan: r.planCum })),
    [series],
  )
  const monthlySeries = useMemo(
    () =>
      series.map((r) => ({
        month: r.month,
        baseline: r.baselineMonthly,
        plan: r.planMonthly,
      })),
    [series],
  )
  const actions = useMemo(() => buildPlanSuggestedActions(plan, projection), [plan, projection])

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

  const patientsNow = projection.units.reduce((s, u) => s + (u.sim.series[0]?.DB ?? 0), 0)
  const patientsHorizon = projection.units.reduce((s, u) => s + u.sim.finalDB, 0)
  const dbGrowingCount = projection.units.filter((u) => {
    const now = u.sim.series[0]?.DB ?? 0
    return u.sim.finalDB > now + 0.5
  }).length
  const dbShrinkingCount = projection.units.filter((u) => {
    const now = u.sim.series[0]?.DB ?? 0
    return u.sim.finalDB < now - 0.5
  }).length
  const dbFlatCount = Math.max(0, total.unitCount - dbGrowingCount - dbShrinkingCount)
  const utilSummary = useMemo(() => summarizePlanUtilization(projection), [projection])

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

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(16rem,1fr)]">
        <div className="flex min-w-0 flex-col gap-4">
          <BaselinePlanChart
            title="Cumulative revenue"
            subtitle={`Baseline vs Plan · ${projection.projectionMonths} mo`}
            data={cumSeries}
          />
          <BaselinePlanChart
            title="Monthly revenue"
            subtitle={`Baseline vs Plan · ${projection.projectionMonths} mo`}
            data={monthlySeries}
            stacked
          />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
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
                      <p className="text-muted-foreground mt-0.5 text-xs leading-snug">
                        {a.detail}
                      </p>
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

          <SiteContributionList sites={siteBars} />
        </div>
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

function BaselinePlanChart({
  title,
  subtitle,
  data,
  stacked = false,
}: {
  title: string
  subtitle: string
  data: Array<{ month: number; baseline: number; plan: number }>
  /** When Plan ≥ Baseline for all months, stack Baseline + lift so total height = Plan. */
  stacked?: boolean
}) {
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

  return (
    <div className="border-border/80 flex min-w-0 flex-col gap-3 rounded-xl border p-3">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        <span className="text-muted-foreground text-xs">{subtitle}</span>
      </div>
      {data.length === 0 ? (
        <p className="text-muted-foreground py-10 text-center text-sm">No series to chart yet.</p>
      ) : (
        <ChartContainer config={config} className="aspect-auto h-[180px] w-full">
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
              width={44}
              tickFormatter={(v) => fmt$k(Number(v))}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => {
                    const m = payload?.[0]?.payload?.month
                    return m != null ? `Month ${m}` : ''
                  }}
                  formatter={(value) => fmt$(Number(value))}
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

function ActionIcon({ tone }: { tone: PlanSuggestedAction['tone'] }) {
  if (tone === 'positive') {
    return <Sparkles className="text-forest mt-0.5 size-3.5 shrink-0" aria-hidden />
  }
  if (tone === 'caution') {
    return <AlertTriangle className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden />
  }
  return <Lightbulb className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden />
}
