import { PnlDetailTable } from '@/components/valuation/PnlDetailTable'
import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { useValuationCalc } from '@/hooks/useValuationCalc'
import { useValuationParameterOverrides } from '@/hooks/useValuationStorageState'
import { defaultPnlSummaryDeltas, isPnlSummaryTriggerParameter } from '@/lib/valuation/engine'
import { clearParameterOverrides, savePnlSummaryDeltas } from '@/lib/valuation/storage'
import { VALUATION_PARAMETER_CATALOG } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { useEffect, useState } from 'react'

export default function ValuationParametersRoute() {
  const { locationSize, locationCount } = useValuationLocation()
  const { overrides, setOverrides } = useValuationParameterOverrides(locationSize)
  const engine = useValuationCalc(locationSize, locationCount, overrides)
  const [resetOpen, setResetOpen] = useState(false)

  // Matches legacy: whenever overrides change and ANY saved override key is a Revenue/COGS/49/50
  // contributor, rewrite the entire pnlsummary slice (including resetting improvement rows 4–7).
  // This intentionally clobbers user edits on the P&L Summary page for those rows.
  useEffect(() => {
    if (Object.keys(overrides).length === 0) return
    const should = Object.keys(overrides).some((k) => {
      const id = Number(k)
      const p = VALUATION_PARAMETER_CATALOG.find((x) => x.parameter_id === id)
      return p != null && isPnlSummaryTriggerParameter(p)
    })
    if (!should) return
    const annualRev = engine.getTotalRevenue() * 12
    if (annualRev <= 0) return
    const deltas = defaultPnlSummaryDeltas({
      parameters: VALUATION_PARAMETER_CATALOG,
      overrides,
      locationSize,
      locationCount,
    })
    savePnlSummaryDeltas(locationSize, deltas)
  }, [overrides, engine, locationSize, locationCount])

  function confirmReset() {
    clearParameterOverrides(locationSize)
    setOverrides({})
    setResetOpen(false)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Parameters</h1>
        <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline">
              Reset parameters
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset parameters for this location size?</AlertDialogTitle>
              <AlertDialogDescription>
                Clears saved overrides for <strong>{locationSize}</strong> only. P&amp;L summary and
                EPA multipliers are not cleared.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={confirmReset}>Reset</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <PnlDetailTable
        engine={engine}
        overrides={overrides}
        onOverridesChange={setOverrides}
        locationCount={locationCount}
      />
    </div>
  )
}
