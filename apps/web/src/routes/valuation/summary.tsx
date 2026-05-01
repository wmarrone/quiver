import { AcquisitionSummaryTables } from '@/components/valuation/AcquisitionSummaryTables'
import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { useValuationCalc } from '@/hooks/useValuationCalc'
import {
  useValuationEpaMultipliers,
  useValuationParameterOverrides,
  useValuationPnlSummary,
} from '@/hooks/useValuationStorageState'
import { defaultPnlSummaryDeltas } from '@/lib/valuation/engine'
import { VALUATION_PARAMETER_CATALOG } from '@quiver/types'
import { useMemo } from 'react'

export default function ValuationSummaryRoute() {
  const { locationSize, locationCount } = useValuationLocation()
  const { overrides } = useValuationParameterOverrides(locationSize)
  const engine = useValuationCalc(locationSize, locationCount, overrides)
  const { stored } = useValuationPnlSummary(locationSize)
  const { multipliers, setMultipliers } = useValuationEpaMultipliers()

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
