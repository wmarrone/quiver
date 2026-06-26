import {
  useVcpTrajectoryProjection,
  VcpTrajectoryCalculationTable,
} from '@/components/vcp/vcpTrajectoryDisplay'
import { VcpTrajectoryHelpPanel } from '@/components/vcp/VcpTrajectoryHelpPanel'
import {
  VcpTrajectoryTrendButton,
  VcpTrajectoryTrendDialog,
} from '@/components/vcp/VcpTrajectoryTrendDialog'
import type { VcpCalculatorMetrics } from '@quiver/types'
import { useState } from 'react'

type VcpTrajectorySummaryCardProps = {
  metrics: VcpCalculatorMetrics
}

export function VcpTrajectorySummaryCard({ metrics }: VcpTrajectorySummaryCardProps) {
  const projection = useVcpTrajectoryProjection(metrics)
  const [dialogOpen, setDialogOpen] = useState(false)

  return (
    <>
      <div className="border-border bg-card w-full shrink-0 rounded-lg border shadow-sm sm:w-auto sm:min-w-[16rem]">
        <div className="border-border flex items-start justify-between gap-2 border-b px-3 py-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Trajectory</p>
            <p className="text-muted-foreground text-xs">
              12-month path · seeded by ACTIVE DATABASE
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <VcpTrajectoryHelpPanel metrics={metrics} />
            <VcpTrajectoryTrendButton
              onClick={() => setDialogOpen(true)}
              disabled={projection === null}
            />
          </div>
        </div>
        <VcpTrajectoryCalculationTable projection={projection} compact />
      </div>
      <VcpTrajectoryTrendDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projection={projection}
      />
    </>
  )
}
