import type { TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import type { RptLocationMonthlyHoursSnapshot } from '@quiver/types'
import { formatMonthYear } from '@/lib/format'

function formatSnapshotMonthLabel(periodEnd: string): string {
  return formatMonthYear(periodEnd)
}

/** Monthly utilization % (0–100), or null when available hours are zero. */
export function monthlyUtilizationPercent(
  availableHours: number,
  usedHours: number,
): number | null {
  if (!Number.isFinite(availableHours) || !Number.isFinite(usedHours) || availableHours <= 0) {
    return null
  }
  return Math.round((100 * usedHours) / availableHours)
}

export function toProviderHoursTrendChartData(
  availableSeries: readonly RptLocationMonthlyHoursSnapshot[],
  usedSeries?: readonly RptLocationMonthlyHoursSnapshot[] | null,
): TrendLineChartPoint[] {
  const hasUsed = usedSeries != null && usedSeries.length > 0
  const usedByPeriodEnd = new Map((usedSeries ?? []).map((point) => [point.periodEnd, point.hours]))

  return availableSeries.map((point) => {
    const usedHours = hasUsed ? (usedByPeriodEnd.get(point.periodEnd) ?? 0) : null
    const utilization = usedHours != null ? monthlyUtilizationPercent(point.hours, usedHours) : null

    return {
      xLabel: formatSnapshotMonthLabel(point.periodEnd),
      value: point.hours,
      secondaryValue: usedHours,
      tooltipExtras:
        utilization != null
          ? [{ label: 'Utilization', value: `${utilization}%` }]
          : usedHours != null
            ? [{ label: 'Utilization', value: '—' }]
            : undefined,
    }
  })
}
