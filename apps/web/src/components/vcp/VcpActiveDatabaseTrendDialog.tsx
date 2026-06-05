import { TrendLineChart, type TrendLineChartPoint } from '@quiver/core-ui/components/charts'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { VcpMetricTrendButton } from '@/components/vcp/VcpMetricTrendButton'
import type { VcpActiveDatabaseMonthlySnapshot, VcpActualsHorizon } from '@quiver/types'

type VcpActiveDatabaseTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  horizon: VcpActualsHorizon
  periodStart: string
  periodEnd: string
  series: readonly VcpActiveDatabaseMonthlySnapshot[]
  practiceOrgCount: number
}

function formatSnapshotMonthLabel(periodEnd: string): string {
  const date = new Date(`${periodEnd}T00:00:00.000Z`)
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function toTrendLineChartData(
  series: readonly VcpActiveDatabaseMonthlySnapshot[],
): TrendLineChartPoint[] {
  return series.map((point, index) => ({
    xLabel: formatSnapshotMonthLabel(point.periodEnd),
    value: point.count,
    secondaryValue: index === 0 ? null : point.count - series[index - 1]!.count,
  }))
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

export function VcpActiveDatabaseTrendDialog({
  open,
  onOpenChange,
  horizon,
  periodStart,
  periodEnd,
  series,
  practiceOrgCount,
}: VcpActiveDatabaseTrendDialogProps) {
  const chartData = toTrendLineChartData(series)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>Active database trend</DialogTitle>
          <DialogDescription className="text-pretty break-words">
            Monthly snapshot for {periodStart} through {periodEnd} ({horizon}): distinct patients
            with completed, arrived, or ready visits in the prior 18 months; rolled up across{' '}
            {practiceRollupLabel(practiceOrgCount)}. Dashed line shows month-over-month change in
            patient count.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart
            data={chartData}
            valueLabel="Active patients"
            secondaryValueLabel="Month change"
          />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}

export function VcpActiveDatabaseTrendButton({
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
      ariaLabel="View active database trend"
    />
  )
}
