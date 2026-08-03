import { Ring, RingLegend } from '@/components/archimedes/archimedesActualsVisuals'
import {
  buildArchimedesPlanningMetricHelp,
  type ArchimedesPlanningMetricKey,
} from '@/components/vcp/vcpMetricDataHelpContent'
import { Card, CardContent, CardHeader } from '@quiver/core-ui/components/ui/card'
import { SignatureCard } from '@quiver/core-ui/components/ui/metric-card'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import type { ReactNode } from 'react'

/** Informational rings use Nightfall Steel so they match the gray signature arrow. */
const COLOR_KEPT = 'var(--night-steel)'
const COLOR_MISSED = 'var(--destructive)'
const COLOR_CANCELED = 'var(--muted-foreground)'

function fmtInt(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return Math.round(n).toLocaleString('en-US')
}

function fmtRate(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return (Math.round(n * 10) / 10).toLocaleString('en-US')
}

function fmtPctPoints(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${Math.round(n * 10) / 10}%`
}

function shareOf(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole) || whole <= 0) return null
  return (part / whole) * 100
}

function perMonth(total: number | null | undefined, months: number): number | null {
  if (total == null || !Number.isFinite(total)) return null
  return total / months
}

function help(key: ArchimedesPlanningMetricKey): string {
  return buildArchimedesPlanningMetricHelp(key)
}

function PlanningMetricCard({
  title,
  titleHelp,
  children,
}: {
  title: string
  titleHelp?: string
  children: ReactNode
}) {
  return (
    <SignatureCard
      variant="steel"
      className="h-full"
      contentClassName="flex h-full flex-col px-3.5 pb-3.5"
    >
      <div
        className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide"
        title={titleHelp}
      >
        {title}
      </div>
      <div className="mt-3 flex min-h-0 flex-1 flex-col">{children}</div>
    </SignatureCard>
  )
}

export type ArchimedesActualsPanelProps = {
  actuals: VcpPlannerActualsResponse
}

/**
 * Informational planning metrics — not used by the Archimedes engine, but useful
 * for operators setting goals. Three signature cards on wide screens (40 / 20 / 40).
 */
export function ArchimedesActualsPanel({ actuals }: ArchimedesActualsPanelProps) {
  const months = actuals.horizon === 'T3' ? 3 : 12
  const horizonLabel = actuals.horizon === 'T3' ? 'last 3 months' : 'last 12 months'
  const horizonShort = actuals.horizon === 'T3' ? '3 mo' : '12 mo'

  const scheduledOppsPerMonth = perMonth(actuals.patientOppScheduledCountActual, months)
  const keptOppsPerMonth = perMonth(actuals.patientOppScheduledCompletedCountActual, months)
  const tnsPerMonth = perMonth(actuals.patientTestedNotSoldCountActual, months)
  const opportunisticPerMonth = perMonth(actuals.opportunisticOppCountActual, months)
  const opportunisticClosedPerMonth = perMonth(actuals.opportunisticOppClosedCountActual, months)

  const reverseReferrals = actuals.bookedPrivateSoldTpaCountActual
  const tpaConversions = actuals.bookedTpaSoldPrivateCountActual

  const scheduledOpps = actuals.patientOppScheduledCountActual ?? 0
  const keptOpps = actuals.patientOppScheduledCompletedCountActual ?? 0
  const missedOpps = Math.max(0, scheduledOpps - keptOpps)
  const missedOppsPerMonth = perMonth(missedOpps, months)

  const testScheduled = actuals.testApptScheduledCountActual ?? 0
  const testKept = actuals.testApptKeptCountActual ?? 0
  const testNoShow = actuals.testApptNoShowCountActual ?? 0
  const testCanceled = actuals.testApptCanceledCountActual ?? 0

  const outcomeRows = [
    {
      color: COLOR_KEPT,
      label: 'kept',
      count: testKept,
      share: shareOf(testKept, testScheduled),
      title: help('testApptKept'),
      tone: 'default' as const,
    },
    {
      color: COLOR_MISSED,
      label: 'no-show',
      count: testNoShow,
      share: shareOf(testNoShow, testScheduled),
      title: help('testApptNoShow'),
      tone: testNoShow > 0 ? ('destructive' as const) : ('default' as const),
    },
    {
      color: COLOR_CANCELED,
      label: 'canceled',
      count: testCanceled,
      share: shareOf(testCanceled, testScheduled),
      title: help('testApptCanceled'),
      tone: 'default' as const,
    },
  ]

  return (
    <Card>
      <CardHeader className="space-y-0 pb-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <div className="text-foreground text-sm font-semibold tracking-tight">
            Planning metrics
          </div>
          <div className="text-muted-foreground text-xs leading-snug">
            Informational · {horizonLabel} · not used in the projection
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)]">
          <PlanningMetricCard title="Appointment Details">
            <div className="flex min-h-0 flex-1 flex-col items-stretch gap-4 sm:flex-row sm:items-start">
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div
                  className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide"
                  title={help('showRate')}
                >
                  Show rate · patient opportunities
                </div>
                <div className="flex items-center gap-3">
                  <Ring
                    centerLabel={fmtPctPoints(actuals.patientOppCompletedRateActual)}
                    segments={[
                      { key: 'kept', value: keptOpps, color: COLOR_KEPT },
                      { key: 'missed', value: missedOpps, color: COLOR_MISSED },
                    ]}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div>
                      <div
                        className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide"
                        title={help('showRateScheduledOpps')}
                      >
                        Kept vs scheduled · {fmtInt(scheduledOpps)} total
                      </div>
                      <div className="mt-1">
                        <RingLegend
                          items={[
                            {
                              color: COLOR_KEPT,
                              value: fmtRate(keptOppsPerMonth),
                              label: '/mo kept',
                            },
                            {
                              color: COLOR_MISSED,
                              value: fmtRate(missedOppsPerMonth),
                              label: '/mo missed',
                            },
                          ]}
                        />
                      </div>
                    </div>
                    <p
                      className="text-muted-foreground text-xs leading-snug"
                      title={help('showRateKeptOpps')}
                    >
                      <span className="text-foreground text-sm font-semibold tabular-nums">
                        {fmtRate(scheduledOppsPerMonth)}
                      </span>{' '}
                      scheduled opps / mo
                    </p>
                  </div>
                </div>
              </div>

              <div className="border-border/70 flex min-w-0 flex-1 flex-col gap-2 border-t pt-4 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
                <div
                  className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide"
                  title={help('testApptScheduled')}
                >
                  Outcomes · {fmtInt(actuals.testApptScheduledCountActual)} test appts
                </div>
                <div className="flex flex-col gap-1.5">
                  {outcomeRows.map((row) => (
                    <div
                      key={row.label}
                      className="flex min-w-0 items-baseline gap-2"
                      title={row.title}
                    >
                      <span
                        className="size-1.5 shrink-0 -translate-y-px rounded-full"
                        style={{ backgroundColor: row.color }}
                        aria-hidden
                      />
                      <span className="text-muted-foreground min-w-0 flex-1 text-xs">
                        {row.label}
                      </span>
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {fmtInt(row.count)}
                      </span>
                      <span
                        className={
                          row.tone === 'destructive'
                            ? 'text-destructive w-12 shrink-0 text-right text-sm font-semibold tabular-nums'
                            : 'text-foreground w-12 shrink-0 text-right text-sm font-semibold tabular-nums'
                        }
                      >
                        {fmtPctPoints(row.share)}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-muted-foreground text-xs leading-snug">
                  Appointment grain — will not tie to show rate
                </p>
              </div>
            </div>
          </PlanningMetricCard>

          <PlanningMetricCard title="Payer crossovers">
            <div className="flex min-h-0 flex-1 items-start gap-4">
              <div className="flex min-w-0 flex-1 flex-col justify-start">
                <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
                  Reverse referrals
                </div>
                <div
                  className={
                    reverseReferrals != null && reverseReferrals > 0
                      ? 'text-destructive mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl'
                      : 'text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl'
                  }
                >
                  {fmtInt(reverseReferrals)}
                </div>
                <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">
                  Booked private → sold TPA
                </p>
              </div>
              <div className="border-border/70 flex min-w-0 flex-1 flex-col justify-start border-l pl-4">
                <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
                  TPA conversions
                </div>
                <div
                  className={
                    tpaConversions != null && tpaConversions > 0
                      ? 'text-forest mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl'
                      : 'text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl'
                  }
                >
                  {fmtInt(tpaConversions)}
                </div>
                <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">
                  Booked TPA → sold private
                </p>
              </div>
            </div>
          </PlanningMetricCard>

          <PlanningMetricCard title="Conversion">
            <div className="flex min-h-0 flex-1 items-start gap-4">
              <div className="flex min-w-0 flex-[1] flex-col justify-start">
                <div className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide">
                  Tested not sold
                </div>
                <div className="text-foreground mt-0.5 text-2xl font-semibold tabular-nums tracking-tight sm:text-3xl">
                  {fmtRate(tnsPerMonth)}
                  <span className="text-muted-foreground text-base font-medium sm:text-lg">
                    {' '}
                    /mo
                  </span>
                </div>
                <p className="text-muted-foreground mt-1.5 text-[11px] leading-snug">
                  {fmtInt(actuals.patientTestedNotSoldCountActual)} in {horizonShort}, no sale in 30
                  days
                </p>
              </div>

              <div className="border-border/70 flex min-w-0 flex-[2] flex-col justify-start gap-3 border-l pl-4">
                <div>
                  <div
                    className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide"
                    title={`${help('opportunisticTests')} ${help('opportunisticShare')}`}
                  >
                    Opportunistic
                  </div>
                  <div className="text-foreground mt-0.5 text-xl font-semibold tabular-nums tracking-tight sm:text-2xl">
                    {fmtRate(opportunisticPerMonth)}
                    <span className="text-muted-foreground text-sm font-medium"> /mo</span>
                    <span className="text-muted-foreground mx-1.5 text-sm font-normal">·</span>
                    <span title={help('opportunisticShare')}>
                      {fmtPctPoints(actuals.opportunisticOppSharePercentActual)}
                    </span>
                    <span className="text-muted-foreground text-sm font-medium">
                      {' '}
                      of completed opportunities
                    </span>
                  </div>
                  <p className="text-muted-foreground mt-1 text-[11px] leading-snug">
                    AUDG on a non-testing visit
                  </p>
                </div>
                <div>
                  <div
                    className="text-muted-foreground text-[10px] font-medium uppercase tracking-wide"
                    title={help('opportunisticClosed')}
                  >
                    Closed
                  </div>
                  <div className="text-foreground mt-0.5 text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
                    {fmtRate(opportunisticClosedPerMonth)}
                    <span className="text-muted-foreground text-sm font-medium"> /mo</span>
                  </div>
                  <p className="text-muted-foreground mt-0.5 text-[11px] leading-snug">
                    HAID sale within 90 days
                  </p>
                </div>
              </div>
            </div>
          </PlanningMetricCard>
        </div>
      </CardContent>
    </Card>
  )
}
