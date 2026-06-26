import { VcpCalculationPathHelpPanel } from '@/components/vcp/VcpCalculationPathHelpPanel'
import {
  useVcpTrajectoryProjection,
  VcpTrajectoryCalculationTable,
} from '@/components/vcp/vcpTrajectoryDisplay'
import { VCP_TRAJECTORY_HELP_SECTIONS } from '@/components/vcp/vcpTrajectoryHelpContent'
import type { VcpCalculatorMetrics } from '@quiver/types'

type VcpTrajectoryHelpPanelProps = {
  metrics: VcpCalculatorMetrics
}

export function VcpTrajectoryHelpPanel({ metrics }: VcpTrajectoryHelpPanelProps) {
  const projection = useVcpTrajectoryProjection(metrics)

  return (
    <VcpCalculationPathHelpPanel
      title="12-month trajectory"
      description="Month-by-month path from your ACTIVE DATABASE seed toward equilibrium, using the PDF active-database recursion."
      ariaLabel="Help: 12-month trajectory"
      tooltipContent="Trajectory help"
      sections={VCP_TRAJECTORY_HELP_SECTIONS}
      liveCalculation={
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Your current calculation</h3>
          <VcpTrajectoryCalculationTable projection={projection} />
        </section>
      }
    />
  )
}
