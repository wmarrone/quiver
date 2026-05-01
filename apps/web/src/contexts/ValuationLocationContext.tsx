/* Valuation route-local provider + hook; co-export is intentional. */
/* eslint-disable react-refresh/only-export-components -- provider + hook pair */
import type { LocationSize } from '@quiver/types'
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'

type ValuationLocationValue = {
  locationSize: LocationSize
  locationCount: number
  setLocationSize: (s: LocationSize) => void
  setLocationCount: (n: number) => void
}

const ValuationLocationContext = createContext<ValuationLocationValue | null>(null)

export function ValuationLocationProvider({ children }: { children: ReactNode }) {
  const [locationSize, setLocationSize] = useState<LocationSize>('small')
  const [locationCount, setLocationCount] = useState(10)
  const value = useMemo(
    () => ({ locationSize, locationCount, setLocationSize, setLocationCount }),
    [locationSize, locationCount],
  )
  return (
    <ValuationLocationContext.Provider value={value}>{children}</ValuationLocationContext.Provider>
  )
}

export function useValuationLocation(): ValuationLocationValue {
  const ctx = useContext(ValuationLocationContext)
  if (ctx == null) {
    throw new Error('useValuationLocation must be used within ValuationLocationProvider')
  }
  return ctx
}
