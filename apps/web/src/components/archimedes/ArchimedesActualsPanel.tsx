import { Card, CardContent, CardHeader } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import {
  buildArchimedesPlanningMetricHelp,
  type ArchimedesPlanningMetricKey,
} from '@/components/vcp/vcpMetricDataHelpContent'

function KpiCell({
  label,
  value,
  hint,
  helpKey,
  alert = false,
}: {
  label: string
  value: string
  hint?: string
  helpKey?: ArchimedesPlanningMetricKey
  alert?: boolean
}) {
  const title = helpKey != null ? buildArchimedesPlanningMetricHelp(helpKey) : undefined
  return (
    <Card size="sm" className={cn(alert && 'border-destructive bg-destructive/5 shadow-none')}>
      <CardContent className="px-3.5 py-0">
        <div
          className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide"
          title={title}
        >
          {label}
        </div>
        <div className={cn('mt-1 text-xl font-semibold tabular-nums', alert && 'text-destructive')}>
          {value}
        </div>
        {hint != null ? <div className="text-muted-foreground mt-0.5 text-xs">{hint}</div> : null}
      </CardContent>
    </Card>
  )
}

function MetricGroup({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle: string
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <div className="text-foreground text-sm font-semibold tracking-tight">{title}</div>
        <div className="text-muted-foreground text-xs leading-snug">{subtitle}</div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
    </div>
  )
}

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

function perMonth(total: number | null | undefined, months: number): number | null {
  if (total == null || !Number.isFinite(total)) return null
  return total / months
}

export type ArchimedesActualsPanelProps = {
  actuals: VcpPlannerActualsResponse
}

/**
 * Informational planning metrics — not used by the Archimedes engine, but useful
 * for operators setting goals. Four internally consistent groups.
 */
export function ArchimedesActualsPanel({ actuals }: ArchimedesActualsPanelProps) {
  const months = actuals.horizon === 'T3' ? 3 : 12
  const horizonLabel = actuals.horizon === 'T3' ? 'last 3 months' : 'last 12 months'

  const scheduledOppsPerMonth = perMonth(actuals.patientOppScheduledCountActual, months)
  const keptOppsPerMonth = perMonth(actuals.patientOppScheduledCompletedCountActual, months)
  const tnsPerMonth = perMonth(actuals.patientTestedNotSoldCountActual, months)
  const opportunisticPerMonth = perMonth(actuals.opportunisticOppCountActual, months)
  const opportunisticClosedPerMonth = perMonth(actuals.opportunisticOppClosedCountActual, months)

  const reverseReferrals = actuals.bookedPrivateSoldTpaCountActual
  const tpaConversions = actuals.bookedTpaSoldPrivateCountActual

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
      <CardContent className="flex flex-col gap-5">
        <MetricGroup
          title="Show rate"
          subtitle="Patient-level scheduled opportunities (new + repurchase-eligible)"
        >
          <KpiCell
            label="Scheduled opps / mo"
            value={fmtRate(scheduledOppsPerMonth)}
            helpKey="showRateScheduledOpps"
            hint={`${fmtInt(actuals.patientOppScheduledCountActual)} booked over the ${horizonLabel}`}
          />
          <KpiCell
            label="Kept opps / mo"
            value={fmtRate(keptOppsPerMonth)}
            helpKey="showRateKeptOpps"
            hint="Arrived, ready, or completed"
          />
          <KpiCell
            label="Show rate"
            value={fmtPctPoints(actuals.patientOppCompletedRateActual)}
            helpKey="showRate"
            hint="Kept ÷ scheduled (same patient cohort)"
          />
        </MetricGroup>

        <MetricGroup
          title="Appointment outcomes"
          subtitle="Appointment-grain testing visits — will not tie out against show rate"
        >
          <KpiCell
            label="Scheduled test appts"
            value={fmtInt(actuals.testApptScheduledCountActual)}
            helpKey="testApptScheduled"
            hint={`Mapped testing visits over the ${horizonLabel}`}
          />
          <KpiCell
            label="Kept"
            value={fmtInt(actuals.testApptKeptCountActual)}
            helpKey="testApptKept"
            hint="Arrived, ready, or completed"
          />
          <KpiCell
            label="No-show"
            value={fmtInt(actuals.testApptNoShowCountActual)}
            helpKey="testApptNoShow"
            alert={
              actuals.testApptNoShowCountActual != null && actuals.testApptNoShowCountActual > 0
            }
            hint="Status no_show"
          />
          <KpiCell
            label="Canceled"
            value={fmtInt(actuals.testApptCanceledCountActual)}
            helpKey="testApptCanceled"
            hint="Status canceled"
          />
        </MetricGroup>

        <MetricGroup
          title="Payer crossovers"
          subtitle="Booked channel vs sold channel on new patients"
        >
          <KpiCell
            label="Reverse referrals"
            value={fmtInt(reverseReferrals)}
            alert={reverseReferrals != null && reverseReferrals > 0}
            hint="Booked private → sold TPA"
          />
          <KpiCell
            label="TPA conversions"
            value={fmtInt(tpaConversions)}
            alert={tpaConversions != null && tpaConversions > 0}
            hint="Booked TPA → sold private"
          />
        </MetricGroup>

        <MetricGroup
          title="Conversion gaps"
          subtitle="Completed opportunities that did not convert, plus opportunistic tests"
        >
          <KpiCell
            label="Tested not sold / mo"
            value={fmtRate(tnsPerMonth)}
            hint={`${fmtInt(actuals.patientTestedNotSoldCountActual)} with no sale in 30 days`}
          />
          <KpiCell
            label="Opportunistic tests / mo"
            value={fmtRate(opportunisticPerMonth)}
            helpKey="opportunisticTests"
            hint="AUDG on a non-testing visit type"
          />
          <KpiCell
            label="Opportunistic closed / mo"
            value={fmtRate(opportunisticClosedPerMonth)}
            helpKey="opportunisticClosed"
            hint="HAID sale within 90 days"
          />
          <KpiCell
            label="Opportunistic share"
            value={fmtPctPoints(actuals.opportunisticOppSharePercentActual)}
            helpKey="opportunisticShare"
            hint="Share of completed opportunities"
          />
        </MetricGroup>
      </CardContent>
    </Card>
  )
}
