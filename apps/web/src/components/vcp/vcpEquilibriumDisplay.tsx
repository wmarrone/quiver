import { formatVcpValue } from '@/components/vcp/vcpCalculatorConfig'
import { equilibriumRequiredFieldLabel } from '@/components/vcp/vcpEquilibriumHelpContent'
import type { VcpEquilibriumHelpVariant } from '@/components/vcp/vcpEquilibriumHelpContent'
import {
  computeVcpEquilibriumProjection,
  computeVcpPlannerEquilibriumProjection,
  listMissingVcpEquilibriumActualFields,
  type VcpActualsHorizon,
  type VcpCalculatorMetrics,
  type VcpEquilibriumProjectionResult,
  type VcpMetricField,
  type VcpPlannerEquilibriumProjectionResult,
} from '@quiver/types'
import { useMemo } from 'react'

export function regimeLabel(regime: 'at-or-above-critical' | 'below-critical'): string {
  return regime === 'at-or-above-critical' ? 'Capacity-bound' : 'Demand-bound'
}

export function formatMissingEquilibriumFields(fields: readonly VcpMetricField[]): string {
  return fields.map((field) => equilibriumRequiredFieldLabel(field)).join(', ')
}

export function useVcpEquilibriumProjection(
  metrics: VcpCalculatorMetrics,
  variant: VcpEquilibriumHelpVariant,
  horizon?: VcpActualsHorizon,
): VcpEquilibriumProjectionResult | VcpPlannerEquilibriumProjectionResult | null {
  return useMemo(() => {
    if (variant === 'planner' && horizon != null) {
      return computeVcpPlannerEquilibriumProjection(metrics, horizon)
    }
    return computeVcpEquilibriumProjection(metrics)
  }, [metrics, variant, horizon])
}

export function useMissingVcpEquilibriumFields(
  metrics: VcpCalculatorMetrics,
): readonly VcpMetricField[] {
  return useMemo(() => listMissingVcpEquilibriumActualFields(metrics), [metrics])
}

type VcpEquilibriumCalculationTableProps = {
  projection: VcpEquilibriumProjectionResult | VcpPlannerEquilibriumProjectionResult | null
  variant: VcpEquilibriumHelpVariant
  horizon?: VcpActualsHorizon
  tableVariant: 'summary' | 'full'
  compact?: boolean
}

function isPlannerProjection(
  projection: VcpEquilibriumProjectionResult | VcpPlannerEquilibriumProjectionResult,
  variant: VcpEquilibriumHelpVariant,
  horizon?: VcpActualsHorizon,
): projection is VcpPlannerEquilibriumProjectionResult {
  return variant === 'planner' && horizon != null && 'windowRevenue' in projection
}

export function VcpEquilibriumCalculationTable({
  projection,
  variant,
  horizon,
  tableVariant,
  compact = false,
}: VcpEquilibriumCalculationTableProps) {
  const cellPadding = compact ? 'px-3 py-2' : 'px-3 py-2.5'

  const regimeValue = projection === null ? '—' : regimeLabel(projection.regime)
  const criticalValue =
    projection === null ? '—' : formatVcpValue('number', projection.criticalAvailableNew)
  const monthlyValue =
    projection === null ? '—' : formatVcpValue('currency', projection.monthlyReward)
  const annualValue =
    projection === null ? '—' : formatVcpValue('currency', projection.annualRevenue)
  const windowRevenueValue =
    projection === null || !isPlannerProjection(projection, variant, horizon)
      ? null
      : formatVcpValue('currency', projection.windowRevenue)
  const revenuePerHourValue =
    projection === null || projection.revenuePerHour === null
      ? '—'
      : formatVcpValue('currency', projection.revenuePerHour)

  const windowRevenueLabel = horizon != null ? `Window revenue (${horizon})` : 'Window revenue'

  const showPlannerSummaryExtras = tableVariant === 'summary' && variant === 'planner'
  const monthlyRowHasMoreBelow = tableVariant === 'full' || showPlannerSummaryExtras

  return (
    <div className="border-border bg-card overflow-hidden rounded-lg border">
      <table className="w-full border-collapse text-sm">
        <tbody>
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>Regime</td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {regimeValue}
            </td>
          </tr>
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Critical threshold (ν̃)
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {criticalValue}
            </td>
          </tr>
          <tr className={monthlyRowHasMoreBelow ? 'border-border border-b' : undefined}>
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Monthly equilibrium (R*)
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {monthlyValue}
            </td>
          </tr>
          {showPlannerSummaryExtras ? (
            <>
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Annual equilibrium revenue
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {annualValue}
                </td>
              </tr>
              <tr>
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Equilibrium revenue / hour
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {revenuePerHourValue}
                </td>
              </tr>
            </>
          ) : null}
          {tableVariant === 'full' ? (
            <>
              {windowRevenueValue != null ? (
                <tr className="border-border border-b">
                  <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                    {windowRevenueLabel}
                  </td>
                  <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                    {windowRevenueValue}
                  </td>
                </tr>
              ) : null}
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Annual revenue
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {annualValue}
                </td>
              </tr>
              <tr>
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Revenue / hour
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {revenuePerHourValue}
                </td>
              </tr>
            </>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

type VcpEquilibriumLiveCalculationSectionProps = {
  metrics: VcpCalculatorMetrics
  variant: VcpEquilibriumHelpVariant
  horizon?: VcpActualsHorizon
}

export function VcpEquilibriumLiveCalculationSection({
  metrics,
  variant,
  horizon,
}: VcpEquilibriumLiveCalculationSectionProps) {
  const projection = useVcpEquilibriumProjection(metrics, variant, horizon)
  const missingFields = useMissingVcpEquilibriumFields(metrics)

  if (projection === null) {
    return (
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Your current calculation</h3>
        <p className="text-muted-foreground text-sm leading-relaxed">
          {missingFields.length > 0 ? (
            <>
              Still missing inputs for:{' '}
              <span className="text-foreground font-medium">
                {formatMissingEquilibriumFields(missingFields)}
              </span>
              .
            </>
          ) : (
            'All nine equilibrium inputs are present, but the model could not compute a result with the current values.'
          )}
        </p>
        {variant === 'calculator' ? (
          <p className="text-muted-foreground text-sm leading-relaxed">
            Use <span className="text-foreground font-medium">Load sample data</span> to populate
            them quickly.
          </p>
        ) : (
          <p className="text-muted-foreground text-sm leading-relaxed">
            Type any missing equilibrium inputs on their cards. Org-hydrated values load when
            planner data is available; otherwise enter a planning assumption so the model can run.
          </p>
        )}
      </section>
    )
  }

  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold">Your current calculation</h3>
      <VcpEquilibriumCalculationTable
        projection={projection}
        variant={variant}
        horizon={horizon}
        tableVariant="full"
      />
    </section>
  )
}
