import { PnlSummaryTable } from '@/components/valuation/PnlSummaryTable'
import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { useValuationCalc } from '@/hooks/useValuationCalc'
import {
  useValuationParameterOverrides,
  useValuationPnlSummary,
} from '@/hooks/useValuationStorageState'
import { defaultPnlSummaryDeltas } from '@/lib/valuation/engine'
import { VALUATION_PARAMETER_CATALOG } from '@quiver/types'
import { useMemo } from 'react'

export default function ValuationPnlSummaryRoute() {
  const { locationSize, locationCount } = useValuationLocation()
  const { overrides } = useValuationParameterOverrides(locationSize)
  const engine = useValuationCalc(locationSize, locationCount, overrides)
  const { stored, setPnl } = useValuationPnlSummary(locationSize)

  const defaultDeltas = useMemo(
    () =>
      defaultPnlSummaryDeltas({
        parameters: VALUATION_PARAMETER_CATALOG,
        overrides,
        locationSize,
        locationCount,
      }),
    [locationSize, locationCount, overrides],
  )

  const pnl = stored ?? defaultDeltas

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">P&amp;L summary</h1>
      <PnlSummaryTable engine={engine} pnl={pnl} onPnlChange={setPnl} />
    </div>
  )
}
