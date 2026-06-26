import {
  useVcpFullModelProjection,
  VcpFullModelCalculationTable,
} from '@/components/vcp/vcpFullModelDisplay'
import { VcpFullModelHelpPanel } from '@/components/vcp/VcpFullModelHelpPanel'
import type { VcpCalculatorMetrics } from '@quiver/types'

type VcpFullModelSummaryCardProps = {
  metrics: VcpCalculatorMetrics
}

export function VcpFullModelSummaryCard({ metrics }: VcpFullModelSummaryCardProps) {
  const projection = useVcpFullModelProjection(metrics)

  return (
    <div className="border-border bg-card w-full shrink-0 rounded-lg border shadow-sm sm:w-auto sm:min-w-[16rem]">
      <div className="border-border flex items-start justify-between gap-2 border-b px-3 py-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Full model</p>
          <p className="text-muted-foreground text-xs">PDF closed form · (1−d) on repurchase</p>
        </div>
        <VcpFullModelHelpPanel metrics={metrics} />
      </div>
      <VcpFullModelCalculationTable projection={projection} compact />
    </div>
  )
}
