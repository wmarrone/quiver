import { AcquisitionSummaryTables } from '@/components/valuation/AcquisitionSummaryTables'
import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { useValuationCalc } from '@/hooks/useValuationCalc'
import {
  useValuationEpaMultipliers,
  useValuationOverrides,
  useValuationPnlSummary,
} from '@/hooks/useValuationStorageState'
import { defaultPnlSummaryState } from '@/lib/valuation/pnlSummary'
import { useMemo } from 'react'

export default function ValuationSummaryRoute() {
  const { locationSize, locationCount } = useValuationLocation()
  const { overrides } = useValuationOverrides(locationSize)
  const engine = useValuationCalc(locationSize, locationCount, overrides)
  const { stored } = useValuationPnlSummary(locationSize)
  const { multipliers, setMultipliers } = useValuationEpaMultipliers()

  const defaultState = useMemo(() => defaultPnlSummaryState(engine), [engine])

  const pnl = stored ?? defaultState

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Acquisition summary</h1>
      <AcquisitionSummaryTables
        engine={engine}
        pnl={pnl}
        epaMultipliers={multipliers}
        onEpaMultipliersChange={setMultipliers}
      />
    </div>
  )
}
