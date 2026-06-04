import { VcpCalculatorGrid } from '@/components/vcp/VcpCalculatorGrid'
import {
  emptyVcpCalculatorMetrics,
  type VcpCalculatorMetrics,
  type VcpMetricField,
} from '@quiver/types'
import { useCallback, useState } from 'react'

export function VcpCalculatorView() {
  const [metrics, setMetrics] = useState<VcpCalculatorMetrics>(emptyVcpCalculatorMetrics)

  const onMetricChange = useCallback(
    (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => {
      setMetrics((prev) => ({
        ...prev,
        [field]: { ...prev[field], [kind]: value },
      }))
    },
    [],
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">VCP Calculator</h1>
      <VcpCalculatorGrid metrics={metrics} onMetricChange={onMetricChange} />
    </div>
  )
}
