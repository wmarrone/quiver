import { VcpCalculatorGrid } from '@/components/vcp/VcpCalculatorGrid'
import { VcpMetricDataHelpDialog } from '@/components/vcp/VcpMetricDataHelpDialog'
import { horizonLabel } from '@/components/vcp/vcpMetricDataHelpContent'
import { useVcpPlannerActualsQuery } from '@/hooks/useVcpPlannerActuals'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { cn } from '@quiver/core-ui/lib/utils'
import {
  emptyVcpCalculatorMetrics,
  VCP_ACTUALS_HORIZONS,
  type VcpActualsHorizon,
  type VcpCalculatorMetrics,
  type VcpMetricField,
} from '@quiver/types'
import { useCallback, useMemo, useState } from 'react'

const REVENUE_LABEL_OVERRIDES = { revenue: 'REVENUE' } as const

export function VcpPlannerView() {
  const [horizon, setHorizon] = useState<VcpActualsHorizon>('T12')
  const [metrics, setMetrics] = useState<VcpCalculatorMetrics>(emptyVcpCalculatorMetrics)
  const { data: actuals, isLoading, isError, error } = useVcpPlannerActualsQuery(horizon)

  const displayMetrics = useMemo(() => {
    if (actuals?.revenueActual == null) {
      return metrics
    }
    return {
      ...metrics,
      revenue: {
        ...metrics.revenue,
        actual: actuals.revenueActual,
      },
    }
  }, [actuals?.revenueActual, metrics])

  const onMetricChange = useCallback(
    (field: VcpMetricField, kind: 'actual' | 'goal', value: number | null) => {
      if (kind !== 'goal') {
        return
      }
      setMetrics((prev) => ({
        ...prev,
        [field]: { ...prev[field], goal: value },
      }))
    },
    [],
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">VCP Planner</h1>
          <VcpMetricDataHelpDialog actuals={actuals ?? null} />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {VCP_ACTUALS_HORIZONS.map((h) => (
            <Button
              key={h}
              type="button"
              size="sm"
              variant={horizon === h ? 'default' : 'outline'}
              onClick={() => setHorizon(h)}
            >
              {horizonLabel(h)}
            </Button>
          ))}
        </div>
      </div>

      <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {isLoading ? (
          <span>Loading actuals…</span>
        ) : actuals != null ? (
          <>
            <span>
              Period: {actuals.periodStart} – {actuals.periodEnd}
            </span>
            {actuals.practiceOrgCount > 1 ? (
              <span>Revenue rolled up across {actuals.practiceOrgCount} practices</span>
            ) : null}
          </>
        ) : null}
      </div>

      {isError ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to load revenue actuals</AlertTitle>
          <AlertDescription>
            {error instanceof Error ? error.message : 'An unexpected error occurred.'}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className={cn(isLoading && 'opacity-70')}>
        <VcpCalculatorGrid
          metrics={displayMetrics}
          labelOverrides={REVENUE_LABEL_OVERRIDES}
          variant="planner"
          onMetricChange={onMetricChange}
        />
      </div>
    </div>
  )
}
