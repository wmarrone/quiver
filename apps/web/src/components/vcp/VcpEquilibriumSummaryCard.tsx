import type { VcpEquilibriumHelpVariant } from '@/components/vcp/vcpEquilibriumHelpContent'
import {
  useVcpEquilibriumProjection,
  VcpEquilibriumCalculationTable,
} from '@/components/vcp/vcpEquilibriumDisplay'
import type { VcpActualsHorizon, VcpCalculatorMetrics } from '@quiver/types'

type VcpEquilibriumSummaryCardProps = {
  metrics: VcpCalculatorMetrics
  variant?: VcpEquilibriumHelpVariant
  horizon?: VcpActualsHorizon
}

export function VcpEquilibriumSummaryCard({
  metrics,
  variant = 'calculator',
  horizon,
}: VcpEquilibriumSummaryCardProps) {
  const projection = useVcpEquilibriumProjection(metrics, variant, horizon)

  return (
    <div className="border-border bg-card w-full shrink-0 rounded-lg border shadow-sm sm:w-auto sm:min-w-[16rem]">
      <VcpEquilibriumCalculationTable
        projection={projection}
        variant={variant}
        horizon={horizon}
        tableVariant="summary"
        compact
      />
    </div>
  )
}
