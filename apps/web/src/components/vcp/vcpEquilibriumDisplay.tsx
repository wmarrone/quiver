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

  const revenueLabel =
    variant === 'planner' && horizon != null
      ? `Window revenue (DA VINCI, ${horizon})`
      : 'Annual revenue (DA VINCI)'
  const revenueValue =
    projection === null
      ? '—'
      : formatVcpValue(
          'currency',
          variant === 'planner' && horizon != null
            ? (projection as VcpPlannerEquilibriumProjectionResult).windowRevenue
            : projection.annualRevenue,
        )
  const revenuePerHourValue =
    projection === null || projection.revenuePerHour === null
      ? '—'
      : formatVcpValue('currency', projection.revenuePerHour)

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
          <tr className={tableVariant === 'full' ? 'border-border border-b' : undefined}>
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Monthly equilibrium (R*)
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {monthlyValue}
            </td>
          </tr>
          {tableVariant === 'full' ? (
            <>
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  {revenueLabel}
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {revenueValue}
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
              Still missing Actual values for:{' '}
              <span className="text-foreground font-medium">
                {formatMissingEquilibriumFields(missingFields)}
              </span>
              .
            </>
          ) : (
            'All nine equilibrium Actual values are present, but the model could not compute a result with the current inputs.'
          )}
        </p>
        {variant === 'calculator' ? (
          <p className="text-muted-foreground text-sm leading-relaxed">
            Use <span className="text-foreground font-medium">Load sample data</span> to populate
            them quickly.
          </p>
        ) : (
          <p className="text-muted-foreground text-sm leading-relaxed">
            Type the six manual Actual fields on their cards. Org-hydrated fields load when planner
            actuals are available.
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
