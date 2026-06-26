import { formatVcpValue } from '@/components/vcp/vcpCalculatorConfig'
import { regimeLabel } from '@/components/vcp/vcpEquilibriumDisplay'
import {
  computeVcpFullModelProjection,
  type VcpCalculatorMetrics,
  type VcpFullModelProjectionResult,
} from '@quiver/types'
import { useMemo } from 'react'

export function useVcpFullModelProjection(
  metrics: VcpCalculatorMetrics,
): VcpFullModelProjectionResult | null {
  return useMemo(() => computeVcpFullModelProjection(metrics), [metrics])
}

type VcpFullModelCalculationTableProps = {
  projection: VcpFullModelProjectionResult | null
  compact?: boolean
}

function formatFractionAsPercent(fraction: number | null): string {
  if (fraction === null) return '—'
  return formatVcpValue('percentage', fraction * 100)
}

export function VcpFullModelCalculationTable({
  projection,
  compact = false,
}: VcpFullModelCalculationTableProps) {
  const cellPadding = compact ? 'px-3 py-2' : 'px-3 py-2.5'

  const regimeValue = projection === null ? '—' : regimeLabel(projection.regime)
  const criticalValue =
    projection === null ? '—' : formatVcpValue('number', projection.criticalAvailableNew)
  const newPatientsValue =
    projection === null ? '—' : formatVcpValue('number', projection.newPatientsSeen)
  const existingPatientsValue =
    projection === null ? '—' : formatVcpValue('number', projection.existingPatientsSeen)
  const monthlyValue =
    projection === null ? '—' : formatVcpValue('currency', projection.monthlyRevenue)
  const annualValue =
    projection === null ? '—' : formatVcpValue('currency', projection.annualRevenue)
  const fractionTimeNewValue =
    projection === null ? '—' : formatFractionAsPercent(projection.fractionTimeNew)
  const fractionRevenueNewValue =
    projection === null ? '—' : formatFractionAsPercent(projection.fractionRevenueNew)
  const revenuePerHourValue =
    projection === null ? '—' : formatVcpValue('currency', projection.revenuePerHour)
  const revenuePerHourNewValue =
    projection === null ? '—' : formatVcpValue('currency', projection.revenuePerHourNew)
  const revenuePerHourExistingValue =
    projection === null ? '—' : formatVcpValue('currency', projection.revenuePerHourExisting)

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
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>New patients</td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {newPatientsValue}
            </td>
          </tr>
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Existing patients
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {existingPatientsValue}
            </td>
          </tr>
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>Monthly revenue</td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {monthlyValue}
            </td>
          </tr>
          <tr className={compact ? 'border-border border-b' : undefined}>
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>Annual revenue</td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {annualValue}
            </td>
          </tr>
          {!compact ? (
            <>
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  % time on new
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {fractionTimeNewValue}
                </td>
              </tr>
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Revenue from new
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {fractionRevenueNewValue}
                </td>
              </tr>
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Revenue / hour (overall)
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {revenuePerHourValue}
                </td>
              </tr>
              <tr className="border-border border-b">
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Revenue / hour (new)
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {revenuePerHourNewValue}
                </td>
              </tr>
              <tr>
                <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                  Revenue / hour (existing)
                </td>
                <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                  {revenuePerHourExistingValue}
                </td>
              </tr>
            </>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}
