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
import type { VcpActualsHorizon, VcpPatientCohortMonthlySnapshot } from '@quiver/types'

type VcpRepurchaseTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  horizon: VcpActualsHorizon
  periodStart: string
  periodEnd: string
  series: readonly VcpPatientCohortMonthlySnapshot[]
  practiceOrgCount: number
}

function formatSnapshotMonthLabel(periodEnd: string): string {
  const date = new Date(`${periodEnd}T00:00:00.000Z`)
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function toTrendLineChartData(
  series: readonly VcpPatientCohortMonthlySnapshot[],
): TrendLineChartPoint[] {
  return series.map((point) => ({
    xLabel: formatSnapshotMonthLabel(point.periodEnd),
    value: point.count,
  }))
}

function practiceRollupLabel(practiceOrgCount: number): string {
  return practiceOrgCount === 1 ? '1 practice org' : `${practiceOrgCount} practice orgs`
}

export function VcpRepurchaseTrendDialog({
  open,
  onOpenChange,
  horizon,
  periodStart,
  periodEnd,
  series,
  practiceOrgCount,
}: VcpRepurchaseTrendDialogProps) {
  const chartData = toTrendLineChartData(series)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>Repurchase opportunity trend</DialogTitle>
          <DialogDescription className="text-pretty break-words">
            Monthly repurchase cohort opportunity counts for {periodStart} through {periodEnd} (
            {horizon}): patients with a hearing test, a prior test at the practice, and a most
            recent prior HAID purchase at least four years before that month&apos;s test; rolled up
            across {practiceRollupLabel(practiceOrgCount)}. The Repurchase card shows the window
            conversion rate (%), not the sum of these monthly counts.
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart data={chartData} valueLabel="Repurchase opportunities" />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}

export function VcpRepurchaseTrendButton({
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
      ariaLabel="View repurchase opportunity trend"
    />
  )
}
