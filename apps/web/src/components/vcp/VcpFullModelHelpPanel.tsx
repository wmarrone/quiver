import { VcpCalculationPathHelpPanel } from '@/components/vcp/VcpCalculationPathHelpPanel'
import {
  useVcpFullModelProjection,
  VcpFullModelCalculationTable,
} from '@/components/vcp/vcpFullModelDisplay'
import { VCP_FULL_MODEL_HELP_SECTIONS } from '@/components/vcp/vcpFullModelHelpContent'
import type { VcpCalculatorMetrics } from '@quiver/types'

type VcpFullModelHelpPanelProps = {
  metrics: VcpCalculatorMetrics
}

export function VcpFullModelHelpPanel({ metrics }: VcpFullModelHelpPanelProps) {
  const projection = useVcpFullModelProjection(metrics)

  return (
    <VcpCalculationPathHelpPanel
      title="Full model"
      description="PDF-style closed-form equilibrium with separate new-patient times, (1 − d) on repurchase, and rich steady-state outputs."
      ariaLabel="Help: full model"
      tooltipContent="Full model help"
      sections={VCP_FULL_MODEL_HELP_SECTIONS}
      liveCalculation={
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">Your current calculation</h3>
          <VcpFullModelCalculationTable projection={projection} />
        </section>
      }
    />
  )
}
