import { toTrajectoryChartData } from '@/components/vcp/vcpTrajectoryDisplay'
import { VcpMetricTrendButton } from '@/components/vcp/VcpMetricTrendButton'
import { TrendLineChart } from '@quiver/core-ui/components/charts'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { formatVcpValue } from '@/components/vcp/vcpCalculatorConfig'
import type { VcpTrajectoryProjectionResult } from '@quiver/types'

type VcpTrajectoryTrendDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  projection: VcpTrajectoryProjectionResult | null
}

export function VcpTrajectoryTrendDialog({
  open,
  onOpenChange,
  projection,
}: VcpTrajectoryTrendDialogProps) {
  const chartData = projection === null ? [] : toTrajectoryChartData(projection.points)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[min(90vh,640px)] min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
          <DialogTitle>12-month trajectory</DialogTitle>
          <DialogDescription className="text-pretty break-words">
            Monthly path from your starting active database toward equilibrium. Solid line: total
            revenue per month. Dashed line: active database size at the start of each month.
            {projection !== null ? (
              <>
                {' '}
                Equilibrium active database target:{' '}
                {formatVcpValue('number', projection.equilibriumExistingCount)} patients.
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          <TrendLineChart
            data={chartData}
            valueLabel="Monthly revenue"
            secondaryValueLabel="Active database"
          />
        </div>
        <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
      </DialogContent>
    </Dialog>
  )
}

export function VcpTrajectoryTrendButton({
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
      ariaLabel="View 12-month trajectory"
    />
  )
}
