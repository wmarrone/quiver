import { PnlSummaryTable } from '@/components/valuation/PnlSummaryTable'
import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { useValuationCalc } from '@/hooks/useValuationCalc'
import { useValuationOverrides, useValuationPnlSummary } from '@/hooks/useValuationStorageState'
import { defaultPnlSummaryState } from '@/lib/valuation/pnlSummary'
import { useMemo } from 'react'

export default function ValuationPnlSummaryRoute() {
  const { locationSize, locationCount } = useValuationLocation()
  const { overrides } = useValuationOverrides(locationSize)
  const engine = useValuationCalc(locationSize, locationCount, overrides)
  const { stored, setPnl } = useValuationPnlSummary(locationSize)

  const defaultState = useMemo(() => defaultPnlSummaryState(engine), [engine])

  const pnl = stored ?? defaultState

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">P&amp;L summary</h1>
      <PnlSummaryTable engine={engine} pnl={pnl} onPnlChange={setPnl} />
    </div>
  )
}
