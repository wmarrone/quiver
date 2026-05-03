import { buildEngine, type ValuationEngine } from '@/lib/valuation/engine'
import { buildValuationInput } from '@/lib/valuation/valuationInput'
import type { LocationSize, Overrides } from '@quiver/types'
import { useMemo } from 'react'

export function useValuationCalc(
  locationSize: LocationSize,
  locationCount: number,
  overrides: Overrides,
): ValuationEngine {
  return useMemo(
    () => buildEngine(buildValuationInput(locationSize, locationCount, overrides)),
    [locationSize, locationCount, overrides],
  )
}
