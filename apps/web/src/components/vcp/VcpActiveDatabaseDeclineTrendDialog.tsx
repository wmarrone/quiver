import { TrendLineChart, type TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import type { VcpActiveDatabaseDeclineMonthlySnapshot, VcpActualsHorizon } from '@quiver/types'
import { VcpMetricTrendButton } from '@/components/vcp/VcpMetricTrendButton'

type VcpActiveDatabaseDeclineTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  horizon: VcpActualsHorizon
  periodStart: string
  periodEnd: string
  series: readonly VcpActiveDatabaseDeclineMonthlySnapshot[]
  practiceOrgCount: number
}

function formatSnapshotMonthLabel(periodEnd: string): string {
  const date = new Date(`${periodEnd}T00:00:00.000Z`)
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function formatDeclineRateTooltip(value: number): string {
  return `${value.toLocaleString()}%`
}

function toTrendLineChartData(
  series: readonly VcpActiveDatabaseDeclineMonthlySnapshot[],
): TrendLineChartPoint[] {
  return series.map((point) => ({
    xLabel: formatSnapshotMonthLabel(point.periodEnd),
    value: point.fellOutCount,
    secondaryValue: point.declineRatePercent,
  }))
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

export function VcpActiveDatabaseDeclineTrendDialog({
  open,
  onOpenChange,
  horizon,
  periodStart,
  periodEnd,
  series,
  practiceOrgCount,
}: VcpActiveDatabaseDeclineTrendDialogProps) {
  const chartData = toTrendLineChartData(series)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>Active database decline trend</DialogTitle>
          <DialogDescription className="text-pretty break-words">
            Monthly fell-out patients for {periodStart} through {periodEnd} ({horizon}): patients
            who left the 18-month active set vs the prior month, divided by that prior month&apos;s
            active database; rolled up across {practiceRollupLabel(practiceOrgCount)}. Dashed line
            shows the monthly decline rate.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart
            data={chartData}
            valueLabel="Patients fell out"
            secondaryValueLabel="Decline rate"
            secondaryFormatTooltipValue={formatDeclineRateTooltip}
          />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}

export function VcpActiveDatabaseDeclineTrendButton({
  onClick,
  disabled,
}: {
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <VcpMetricTrendButton
      onClick={onClick}
      disabled={disabled}
      ariaLabel="View active database decline trend"
    />
  )
}
