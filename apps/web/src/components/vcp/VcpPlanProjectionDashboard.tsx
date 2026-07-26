import { fmt$, fmt$k } from '@/components/archimedes/format'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from '@quiver/core-ui/components/charts'
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@quiver/core-ui/components/ui/chart'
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
  baseline: { label: 'Baseline', color: 'var(--color-stone-500, #78716c)' },
  plan: { label: 'Plan', color: 'var(--color-emerald-700, #047857)' },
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

  const growingCount = projection.units.filter(
    (u) => u.sim.finalAnnual > u.sim.annualNow + 1,
  ).length
  const shrinkingCount = projection.units.filter(
    (u) => u.sim.finalAnnual < u.sim.annualNow - 1,
  ).length
  const flatCount = Math.max(0, total.unitCount - growingCount - shrinkingCount)

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.35fr)_minmax(0,1.35fr)_minmax(0,0.9fr)]">
        <PlanRevenueCard
          cumRev={total.cumRev}
          cumLift={cumLift}
          revPerHour={revPerHourAvg}
          horizonMonths={projection.projectionMonths}
        />
        <ChangeKpi
          label="Annual at horizon"
          fromLabel="Baseline"
          toLabel="Plan"
          from={baseline.finalAnnual}
          to={total.finalAnnual}
          delta={annualLift}
          horizonMonths={projection.projectionMonths}
          cadence="annual"
        />
        <ChangeKpi
          label="Monthly at horizon"
          fromLabel="Baseline"
          toLabel="Plan"
          from={baseline.finalMonthly}
          to={total.finalMonthly}
          delta={monthlyLift}
          horizonMonths={projection.projectionMonths}
          cadence="monthly"
        />
        <SiteTrajectoryCard
          growing={growingCount}
          shrinking={shrinkingCount}
          flat={flatCount}
          total={total.unitCount}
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
          <aside className="border-border/80 bg-muted/25 flex min-w-0 flex-col rounded-xl border p-3">
            <div className="mb-2 flex items-center gap-1.5">
              <Lightbulb
                className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400"
                aria-hidden
              />
              <h3 className="text-sm font-semibold tracking-tight">Suggested actions</h3>
            </div>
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
          </aside>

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

function deltaTone(delta: number): 'up' | 'down' | 'flat' {
  if (Math.abs(delta) < 1) return 'flat'
  return delta > 0 ? 'up' : 'down'
}

function toneClass(tone: 'up' | 'down' | 'flat'): string {
  if (tone === 'up') return 'text-emerald-700 dark:text-emerald-400'
  if (tone === 'down') return 'text-rose-700 dark:text-rose-400'
  return 'text-muted-foreground'
}

const stackConfig = {
  baseline: { label: 'Baseline', color: 'var(--color-stone-500, #78716c)' },
  lift: { label: 'Plan lift', color: 'var(--color-emerald-700, #047857)' },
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
    <div className="bg-muted/40 flex min-h-[9.5rem] flex-col rounded-xl px-4 py-3 sm:min-h-[11rem]">
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        Plan revenue
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col justify-center gap-3">
        <div>
          <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
            Cumulative
          </div>
          <div className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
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
    </div>
  )
}

/** Tall card: Plan (emphasized) then Baseline on the left; impact story on the right. */
function ChangeKpi({
  label,
  fromLabel,
  toLabel,
  from,
  to,
  delta,
  horizonMonths,
  cadence,
}: {
  label: string
  fromLabel: string
  toLabel: string
  from: number
  to: number
  delta: number
  horizonMonths: number
  cadence: 'annual' | 'monthly'
}) {
  const tone = deltaTone(delta)
  const pctChange = from !== 0 ? delta / Math.abs(from) : delta === 0 ? 0 : 1
  const impact = impactCopy({ tone, delta, pctChange, horizonMonths, cadence })

  return (
    <div className="bg-muted/40 flex min-h-[9.5rem] flex-col rounded-xl px-4 py-3 sm:min-h-[11rem]">
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        {label}
      </div>
      <div className="mt-3 flex min-h-0 flex-1 items-stretch gap-4">
        <div className="flex min-w-0 shrink-0 flex-col justify-center gap-3">
          <div>
            <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
              {toLabel}
            </div>
            <div className="text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
              {fmt$(to)}
            </div>
          </div>
          <div>
            <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
              {fromLabel}
            </div>
            <div className="text-muted-foreground mt-0.5 text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
              {fmt$(from)}
            </div>
          </div>
        </div>

        <div
          className={`border-border/70 flex min-w-0 flex-1 flex-col justify-center border-l pl-4 ${toneClass(tone)}`}
        >
          <div className="flex items-center gap-1.5 text-sm font-semibold tabular-nums tracking-tight">
            {tone === 'up' ? (
              <TrendingUp className="size-4 shrink-0" aria-hidden />
            ) : tone === 'down' ? (
              <TrendingDown className="size-4 shrink-0" aria-hidden />
            ) : null}
            <span>{tone === 'flat' ? 'No lift' : `${delta > 0 ? '+' : ''}${fmt$(delta)}`}</span>
          </div>
          <p className="text-foreground/80 mt-1.5 text-xs leading-snug">{impact.headline}</p>
          <p className="text-muted-foreground mt-1 text-[11px] leading-snug">{impact.detail}</p>
        </div>
      </div>
    </div>
  )
}

function impactCopy({
  tone,
  delta,
  pctChange,
  horizonMonths,
  cadence,
}: {
  tone: 'up' | 'down' | 'flat'
  delta: number
  pctChange: number
  horizonMonths: number
  cadence: 'annual' | 'monthly'
}): { headline: string; detail: string } {
  const rate = cadence === 'annual' ? 'annual run-rate' : 'monthly run-rate'
  const pctLabel = `${Math.round(Math.abs(pctChange) * 100)}%`

  if (tone === 'flat') {
    return {
      headline: 'Plan matches Baseline',
      detail: `No ${rate} change at month ${horizonMonths}. Activate site scenarios to model lift.`,
    }
  }
  if (tone === 'up') {
    return {
      headline: `+${pctLabel} vs Baseline`,
      detail: `Plan raises ${rate} by ${fmt$(delta)} by the end of the ${horizonMonths}-month horizon.`,
    }
  }
  return {
    headline: `−${pctLabel} vs Baseline`,
    detail: `Plan finishes ${fmt$(Math.abs(delta))} below Baseline ${rate} at month ${horizonMonths}.`,
  }
}

function SiteTrajectoryCard({
  growing,
  shrinking,
  flat,
  total,
}: {
  growing: number
  shrinking: number
  flat: number
  total: number
}) {
  const lean = growing > shrinking ? 'up' : shrinking > growing ? 'down' : ('flat' as const)

  return (
    <div className="bg-muted/40 flex min-h-[9.5rem] flex-col rounded-xl px-4 py-3 sm:min-h-[11rem]">
      <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
        Site trajectory
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col justify-center gap-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <div className="text-2xl font-semibold tabular-nums tracking-tight text-emerald-800 sm:text-3xl dark:text-emerald-400">
              {growing}
            </div>
            <div className="text-muted-foreground mt-0.5 text-xs font-medium uppercase tracking-wide">
              Growing
            </div>
          </div>
          <div>
            <div className="text-2xl font-semibold tabular-nums tracking-tight text-rose-800 sm:text-3xl dark:text-rose-400">
              {shrinking}
            </div>
            <div className="text-muted-foreground mt-0.5 text-xs font-medium uppercase tracking-wide">
              Shrinking
            </div>
          </div>
        </div>
        <p className={`text-xs leading-snug ${toneClass(lean)}`}>
          {total === 0
            ? 'No sites in this plan yet.'
            : lean === 'up'
              ? 'More sites grow than shrink over the horizon.'
              : lean === 'down'
                ? 'More sites shrink than grow — review those scenarios.'
                : flat === total
                  ? 'All sites are flat over the horizon.'
                  : 'Growing and shrinking sites are balanced.'}
        </p>
      </div>
    </div>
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
    return (
      <Sparkles
        className="mt-0.5 size-3.5 shrink-0 text-emerald-700 dark:text-emerald-400"
        aria-hidden
      />
    )
  }
  if (tone === 'caution') {
    return (
      <AlertTriangle
        className="mt-0.5 size-3.5 shrink-0 text-amber-700 dark:text-amber-400"
        aria-hidden
      />
    )
  }
  return <Lightbulb className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden />
}
