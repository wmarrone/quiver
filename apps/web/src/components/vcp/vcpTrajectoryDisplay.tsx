import { formatVcpValue } from '@/components/vcp/vcpCalculatorConfig'
import { regimeLabel } from '@/components/vcp/vcpEquilibriumDisplay'
import type { TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import {
  computeVcpTrajectoryProjection,
  type TrajectoryPoint,
  type VcpCalculatorMetrics,
  type VcpTrajectoryProjectionResult,
} from '@quiver/types'
import { useMemo } from 'react'

export function useVcpTrajectoryProjection(
  metrics: VcpCalculatorMetrics,
): VcpTrajectoryProjectionResult | null {
  return useMemo(() => computeVcpTrajectoryProjection(metrics), [metrics])
}

export function trajectoryPeriodLabel(period: number): string {
  return `M${period}`
}

export function toTrajectoryChartData(points: readonly TrajectoryPoint[]): TrendLineChartPoint[] {
  return points.map((point) => ({
    xLabel: trajectoryPeriodLabel(point.period),
    value: point.totalRevenue,
    secondaryValue: point.existingCount,
  }))
}

export function formatActiveDatabaseTrendLabel(projection: VcpTrajectoryProjectionResult): string {
  const magnitude = formatVcpValue('number', Math.abs(projection.activeDatabaseChange))
  switch (projection.activeDatabaseTrend) {
    case 'growing':
      return `Growing (+${magnitude})`
    case 'shrinking':
      return `Shrinking (−${magnitude})`
    case 'stable':
      return 'Stable'
  }
}

type VcpTrajectoryCalculationTableProps = {
  projection: VcpTrajectoryProjectionResult | null
  compact?: boolean
}

export function VcpTrajectoryCalculationTable({
  projection,
  compact = false,
}: VcpTrajectoryCalculationTableProps) {
  const cellPadding = compact ? 'px-3 py-2' : 'px-3 py-2.5'

  const regimeValue = projection === null ? '—' : regimeLabel(projection.regime)
  const criticalValue =
    projection === null ? '—' : formatVcpValue('number', projection.criticalAvailableNew)
  const startActiveDatabaseValue =
    projection === null ? '—' : formatVcpValue('number', projection.startExistingCount)
  const month12ActiveDatabaseValue =
    projection === null ? '—' : formatVcpValue('number', projection.terminal.existingCount)
  const equilibriumActiveDatabaseValue =
    projection === null ? '—' : formatVcpValue('number', projection.equilibriumExistingCount)
  const activeDatabaseTrendValue =
    projection === null ? '—' : formatActiveDatabaseTrendLabel(projection)
  const terminalRevenueValue =
    projection === null ? '—' : formatVcpValue('currency', projection.terminal.monthlyRevenue)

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
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Start active database
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {startActiveDatabaseValue}
            </td>
          </tr>
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Month 12 active database
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {month12ActiveDatabaseValue}
            </td>
          </tr>
          <tr className="border-border border-b">
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>
              Active database trend
            </td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {activeDatabaseTrendValue}
            </td>
          </tr>
          {!compact ? (
            <tr className="border-border border-b">
              <td className={`text-muted-foreground ${cellPadding} font-medium`}>
                Equilibrium active database
              </td>
              <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
                {equilibriumActiveDatabaseValue}
              </td>
            </tr>
          ) : null}
          <tr>
            <td className={`text-muted-foreground ${cellPadding} font-medium`}>Month 12 revenue</td>
            <td className={`${cellPadding} text-right font-semibold tabular-nums`}>
              {terminalRevenueValue}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
