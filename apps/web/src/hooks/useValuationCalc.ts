import { createValuationEngine, type ValuationEngine } from '@/lib/valuation/engine'
import { VALUATION_PARAMETER_CATALOG } from '@quiver/types'
import type { LocationSize, ParameterOverrides } from '@quiver/types'
import { useMemo } from 'react'

export function useValuationCalc(
  locationSize: LocationSize,
  locationCount: number,
  overrides: ParameterOverrides,
): ValuationEngine {
  return useMemo(
    () =>
      createValuationEngine({
        parameters: VALUATION_PARAMETER_CATALOG,
        overrides,
        locationSize,
        locationCount,
      }),
    [locationSize, locationCount, overrides],
  )
}
