import { VcpCalculatorGrid } from '@/components/vcp/VcpCalculatorGrid'
import { VcpEquilibriumHelpPanel } from '@/components/vcp/VcpEquilibriumHelpPanel'
import { VcpEquilibriumSummaryCard } from '@/components/vcp/VcpEquilibriumSummaryCard'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  applyVcpEquilibriumProjections,
  applyVcpEquilibriumSampleActuals,
  emptyVcpCalculatorMetrics,
  type VcpCalculatorMetrics,
  type VcpMetricField,
} from '@quiver/types'
import { useCallback, useMemo, useState } from 'react'

export function VcpCalculatorView() {
  const [metrics, setMetrics] = useState<VcpCalculatorMetrics>(emptyVcpCalculatorMetrics)

  const displayMetrics = useMemo(() => applyVcpEquilibriumProjections(metrics), [metrics])

  const onMetricChange = useCallback(
    (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => {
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
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">VCP Calculator</h1>
            <VcpEquilibriumHelpPanel metrics={metrics} variant="calculator" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={loadSampleData}
              title="Fill equilibrium inputs with example monthly values"
            >
              Load sample data
            </Button>
          </div>
          <p className="text-muted-foreground mt-1 text-sm">
            Enter actuals below; DA VINCI calculates potential equilibrium revenue from those
            inputs.
          </p>
        </div>
        <VcpEquilibriumSummaryCard metrics={metrics} />
      </div>
      <VcpCalculatorGrid metrics={displayMetrics} onMetricChange={onMetricChange} />
    </div>
  )
}
