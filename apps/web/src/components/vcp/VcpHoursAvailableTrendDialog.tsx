import { VcpMetricTrendButton } from '@/components/vcp/VcpMetricTrendButton'
import { toProviderHoursTrendChartData } from '@/components/vcp/vcpProviderHoursTrendData'
import { TrendLineChart } from '@quiver/core-ui/components/charts'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import type { RptLocationMonthlyHoursSnapshot, VcpActualsHorizon } from '@quiver/types'

type VcpHoursAvailableTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  horizon: VcpActualsHorizon
  periodStart: string
  periodEnd: string
  series: readonly RptLocationMonthlyHoursSnapshot[]
  usedSeries?: readonly RptLocationMonthlyHoursSnapshot[] | null
  practiceOrgCount: number
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

export function VcpHoursAvailableTrendDialog({
  open,
  onOpenChange,
  horizon,
  periodStart,
  periodEnd,
  series,
  usedSeries = null,
  practiceOrgCount,
}: VcpHoursAvailableTrendDialogProps) {
  const hasUsed = usedSeries != null && usedSeries.length > 0
  const chartData = toProviderHoursTrendChartData(series, usedSeries)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>Available hours trend</DialogTitle>
          <DialogDescription className="text-pretty break-words">
            {hasUsed
              ? `Monthly available and used provider hours for ${periodStart} through ${periodEnd} (${horizon}): rolled up across all locations in ${practiceRollupLabel(practiceOrgCount)}. Solid line is available hours; dashed line is used hours from qualifying visits. Tooltip shows utilization for the hovered month. Card total is the sum of the monthly available values.`
              : `Monthly available provider hours for ${periodStart} through ${periodEnd} (${horizon}): rolled up across all locations in ${practiceRollupLabel(practiceOrgCount)}. Card total is the sum of these monthly values.`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart
            data={chartData}
            valueLabel="Available hours"
            secondaryValueLabel={hasUsed ? 'Used hours' : undefined}
            secondaryFormatTooltipValue={hasUsed ? (value) => value.toLocaleString() : undefined}
            secondarySharesLeftAxis={hasUsed}
          />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}

export function VcpHoursAvailableTrendButton({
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
      ariaLabel="View available hours trend"
    />
  )
}
