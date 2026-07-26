import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import type { VcpPlannerActualsResponse } from '@quiver/types'
import type { ReactNode } from 'react'
import { fmt$ } from './format'

function KpiCell({
  label,
  value,
  hint,
  alert = false,
}: {
  label: string
  value: string
  hint?: string
  alert?: boolean
}) {
  return (
    <Card size="sm" className={cn(alert && 'border-destructive bg-destructive/5 shadow-none')}>
      <CardContent className="px-3.5 py-0">
        <div className="text-muted-foreground text-[11px] font-medium uppercase tracking-wide">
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

function fmtInt(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return Math.round(n).toLocaleString('en-US')
}

function fmtRate(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return (Math.round(n * 10) / 10).toLocaleString('en-US')
}

function fmtUsd(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return fmt$(n)
}

function fmtPctPoints(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—'
  return `${Math.round(n)}%`
}

function perMonth(total: number | null | undefined, months: number): number | null {
  if (total == null || !Number.isFinite(total)) return null
  return total / months
}

export type ArchimedesActualsPanelProps = {
  actuals: VcpPlannerActualsResponse
  /** Optional trend button rendered in the Revenue hero header. */
  revenueTrendButton?: ReactNode
}

export function ArchimedesActualsPanel({
  actuals,
  revenueTrendButton,
}: ArchimedesActualsPanelProps) {
  const months = actuals.horizon === 'T3' ? 3 : 12
  const horizonLabel = actuals.horizon === 'T3' ? 'last 3 months' : 'last 12 months'

  const monthlyRevenue = perMonth(actuals.revenueActual, months)
  const annualRevenue = monthlyRevenue != null ? monthlyRevenue * 12 : null
  const db = actuals.activeDatabaseCountActual
  const util = actuals.utilizationActual
  const utilAlert = util != null && util >= 98
  const tpaPct = actuals.tpaUnitPercentActual
  const privateAtp =
    actuals.privateAverageTransactionPriceActual ?? actuals.averageTransactionPriceActual

  const newPatientsPerMonth = perMonth(actuals.facts.newPatientCount, months)
  const privateNewPerMonth = perMonth(actuals.newPatientPrivateCountActual, months)
  const tpaNewPerMonth = perMonth(actuals.newPatientTpaCountActual, months)
  const repurchasePerMonth = perMonth(actuals.facts.repurchaseOppCount, months)
  const scheduledPerMonth = perMonth(actuals.patientOppScheduledCountActual, months)
  const oppsPerMonth = perMonth(actuals.patientOpportunityCountActual, months)
  const tnsPerMonth = perMonth(actuals.patientTestedNotSoldCountActual, months)
  const hoursUsedPerMonth = perMonth(actuals.usedProviderHoursActual, months)
  const hoursAvailPerMonth = perMonth(actuals.hoursAvailableActual, months)
  const unitsPerMonth = perMonth(actuals.totalUnitCountActual, months)
  const tpaConversions = actuals.bookedTpaSoldPrivateCountActual
  const reverseReferrals = actuals.bookedPrivateSoldTpaCountActual

  return (
    <div className="flex flex-col gap-3.5">
      <Card className="bg-muted/40 border-border">
        <CardContent className="px-4 py-0">
          <div className="flex items-start justify-between gap-2">
            <div className="text-muted-foreground text-[11px] font-semibold uppercase tracking-wide">
              Revenue right now · Current Actuals
            </div>
            {revenueTrendButton != null ? (
              <div className="shrink-0">{revenueTrendButton}</div>
            ) : null}
          </div>
          <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
            {fmtUsd(annualRevenue)}
            <span className="text-muted-foreground text-lg font-semibold"> / yr</span>
          </div>
          <div className="text-muted-foreground mt-1 text-sm">
            {fmtUsd(monthlyRevenue)} per month · database of {fmtInt(db)}
          </div>
          <div className="text-muted-foreground mt-0.5 text-xs">
            Annualized from the {horizonLabel}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <KpiCell
          label="New patients / mo"
          value={fmtRate(newPatientsPerMonth)}
          hint={
            privateNewPerMonth != null || tpaNewPerMonth != null
              ? `${fmtRate(privateNewPerMonth)} private · ${fmtRate(tpaNewPerMonth)} TPA (booked)`
              : 'Measured new-patient cohort'
          }
        />
        <KpiCell
          label="Private new patients / mo"
          value={fmtRate(privateNewPerMonth)}
          hint="Booked private-pay (unmapped defaults private)"
        />
        <KpiCell
          label="TPA new patients / mo"
          value={fmtRate(tpaNewPerMonth)}
          hint="Booked via TPA appointment type"
        />
        <KpiCell
          label="TPA share of units"
          value={fmtPctPoints(tpaPct)}
          hint={
            tpaPct != null
              ? `${fmtInt(actuals.tpaUnitCountActual)} of ${fmtInt(actuals.totalUnitCountActual)} HAID units`
              : 'Managed-care share of HAID units'
          }
        />
        <KpiCell
          label="Capacity used now"
          value={fmtPctPoints(util)}
          alert={utilAlert}
          hint={utilAlert ? 'Provider is fully booked' : 'Room to see more patients'}
        />
        <KpiCell
          label="Provider hours used / mo"
          value={fmtRate(hoursUsedPerMonth)}
          hint={
            hoursAvailPerMonth != null
              ? `of ${fmtRate(hoursAvailPerMonth)} available`
              : 'Qualifying visit time'
          }
        />
        <KpiCell
          label="Close rate"
          value={fmtPctPoints(actuals.closeRateActual)}
          hint="New-patient close rate"
        />
        <KpiCell
          label="TPA fit rate"
          value={fmtPctPoints(actuals.tpaCloseRateActual)}
          hint="Booked-TPA close rate (90-day HAID)"
        />
        <KpiCell
          label="Private avg transaction price"
          value={fmtUsd(privateAtp)}
          hint="Clean private-pay ATP"
        />
        <KpiCell
          label="HAID units / mo"
          value={fmtRate(unitsPerMonth)}
          hint={`${fmtInt(actuals.totalUnitCountActual)} over the ${horizonLabel}`}
        />
        <KpiCell
          label="Repurchase opps / mo"
          value={fmtRate(repurchasePerMonth)}
          hint="Measured repurchase cohort"
        />
        <KpiCell
          label="Scheduled opps / mo"
          value={fmtRate(scheduledPerMonth)}
          hint={`${fmtInt(actuals.patientOppScheduledCountActual)} booked over the ${horizonLabel}`}
        />
        <KpiCell
          label="Completed opps / mo"
          value={fmtRate(oppsPerMonth)}
          hint="New + repurchase cohort completed"
        />
        <KpiCell
          label="Show rate"
          value={fmtPctPoints(actuals.patientOppCompletedRateActual)}
          hint="Arrived/ready/completed of scheduled"
        />
        <KpiCell
          label="Tested not sold / mo"
          value={fmtRate(tnsPerMonth)}
          hint={`${fmtInt(actuals.patientTestedNotSoldCountActual)} with no sale in 30 days`}
        />
        <KpiCell
          label="Revenue / provider hour"
          value={fmtUsd(actuals.revenuePerHourActual)}
          hint="Value per hour of capacity"
        />
        <KpiCell
          label="Database decline"
          value={fmtPctPoints(actuals.activeDatabaseDeclineRateActual)}
          hint="Avg monthly decline"
        />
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
      </div>
    </div>
  )
}
