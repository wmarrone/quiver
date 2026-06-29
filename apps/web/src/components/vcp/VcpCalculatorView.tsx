import { VcpCalculatorGrid } from '@/components/vcp/VcpCalculatorGrid'
import { VcpEquilibriumDebugPanel } from '@/components/vcp/VcpEquilibriumDebugPanel'
import { VcpEquilibriumHelpPanel } from '@/components/vcp/VcpEquilibriumHelpPanel'
import { VcpEquilibriumSummaryCard } from '@/components/vcp/VcpEquilibriumSummaryCard'
import { VcpFullModelSummaryCard } from '@/components/vcp/VcpFullModelSummaryCard'
import { VcpTrajectorySummaryCard } from '@/components/vcp/VcpTrajectorySummaryCard'
import { VCP_TOOLTIP_DELAY_MS } from '@/components/vcp/vcpCalculatorConfig'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import {
  applyVcpEquilibriumActuals,
  applyVcpEquilibriumSampleActuals,
  emptyVcpCalculatorMetrics,
  type VcpCalculatorMetrics,
  type VcpMetricField,
} from '@quiver/types'
import { useCallback, useMemo, useState } from 'react'

const COMPUTED_ACTUAL_FIELDS = new Set<VcpMetricField>(['revenue', 'revenuePerHour'])

export function VcpCalculatorView() {
  const [metrics, setMetrics] = useState<VcpCalculatorMetrics>(emptyVcpCalculatorMetrics)

  const displayMetrics = useMemo(() => applyVcpEquilibriumActuals(metrics), [metrics])

  const onMetricChange = useCallback(
    (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => {
      if (kind === 'actual' && COMPUTED_ACTUAL_FIELDS.has(field)) {
        return
      }
      setMetrics((prev) => ({
        ...prev,
        [field]: { ...prev[field], [kind]: value },
      }))
    },
    [],
  )

  const loadSampleData = useCallback(() => {
    setMetrics((prev) => applyVcpEquilibriumSampleActuals(prev))
  }, [])

  return (
    <TooltipProvider delayDuration={VCP_TOOLTIP_DELAY_MS}>
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">VCP Calculator</h1>
              <VcpEquilibriumHelpPanel metrics={metrics} variant="calculator" />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={loadSampleData}
                    aria-label="Load sample data"
                  >
                    Load sample data
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Fill equilibrium inputs with example monthly values</TooltipContent>
              </Tooltip>
            </div>
            <p className="text-muted-foreground mt-1 text-sm">
              Enter your operating inputs; the equilibrium model estimates your best-case revenue.
            </p>
          </div>
          <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row">
            <VcpEquilibriumSummaryCard metrics={metrics} />
            <VcpFullModelSummaryCard metrics={metrics} />
            <VcpTrajectorySummaryCard metrics={metrics} />
          </div>
        </div>
        <VcpEquilibriumDebugPanel metrics={metrics} />
        <VcpCalculatorGrid metrics={displayMetrics} onMetricChange={onMetricChange} />
      </div>
    </TooltipProvider>
  )
}
