import { PnlDetailTable } from '@/components/valuation/PnlDetailTable'
import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { useValuationCalc } from '@/hooks/useValuationCalc'
import { useValuationOverrides } from '@/hooks/useValuationStorageState'
import { defaultPnlSummaryState } from '@/lib/valuation/pnlSummary'
import { isOverridesEmpty, overridesTriggerPnlRegeneration } from '@/lib/valuation/overridesTrigger'
import { clearOverrides, savePnlSummaryState } from '@/lib/valuation/storage'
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
  const { overrides, setOverrides } = useValuationOverrides(locationSize)
  const engine = useValuationCalc(locationSize, locationCount, overrides)
  const [resetOpen, setResetOpen] = useState(false)

  useEffect(() => {
    if (isOverridesEmpty(overrides)) return
    if (!overridesTriggerPnlRegeneration(overrides)) return
    const annualRev = engine.getTotalRevenue() * 12
    if (annualRev <= 0) return
    savePnlSummaryState(locationSize, defaultPnlSummaryState(engine))
  }, [overrides, engine, locationSize])

  function confirmReset() {
    clearOverrides(locationSize)
    setOverrides({})
    setResetOpen(false)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">P&amp;L detail</h1>
        <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="outline">
              Reset overrides
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset saved overrides for this location size?</AlertDialogTitle>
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
