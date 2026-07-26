import { VcpMetricTrendButton } from '@/components/vcp/VcpMetricTrendButton'
import { TrendLineChart, type TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import type { VcpActualsHorizon, VcpNewPatientChannelMonthlySnapshot } from '@quiver/types'

type VcpNewPatientTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  horizon: VcpActualsHorizon
  periodStart: string
  periodEnd: string
  series: readonly VcpNewPatientChannelMonthlySnapshot[]
  practiceOrgCount: number
}

function formatSnapshotMonthLabel(periodEnd: string): string {
  const date = new Date(`${periodEnd}T00:00:00.000Z`)
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function toTrendLineChartData(
  series: readonly VcpNewPatientChannelMonthlySnapshot[],
): TrendLineChartPoint[] {
  return series.map((point) => ({
    xLabel: formatSnapshotMonthLabel(point.periodEnd),
    value: point.privateCount,
    secondaryValue: point.tpaCount,
  }))
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

function formatCountTooltip(value: number): string {
  return value.toLocaleString()
}

export function VcpNewPatientTrendDialog({
  open,
  onOpenChange,
  horizon,
  periodStart,
  periodEnd,
  series,
  practiceOrgCount,
}: VcpNewPatientTrendDialogProps) {
  const chartData = toTrendLineChartData(series)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>New patient trend</DialogTitle>
          <DialogDescription className="text-pretty break-words">
            Monthly new patients by booked payer channel for {periodStart} through {periodEnd} (
            {horizon}): patients whose first-ever hearing test at the practice falls in that month,
            split by appointment-type mapping (unmapped counts as private); rolled up across{' '}
            {practiceRollupLabel(practiceOrgCount)}. Solid line is private; dashed line is TPA. Card
            total is the sum of both channels across these months.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart
            data={chartData}
            valueLabel="Private"
            secondaryValueLabel="TPA"
            secondaryFormatTooltipValue={formatCountTooltip}
            secondarySharesLeftAxis
          />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}

export function VcpNewPatientTrendButton({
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
      ariaLabel="View new patient trend"
    />
  )
}
