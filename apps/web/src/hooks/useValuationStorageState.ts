import {
  getValuationStorageVersion,
  loadEpaMultipliers,
  loadParameterOverrides,
  loadPnlSummaryDeltas,
  saveEpaMultipliers,
  saveParameterOverrides,
  savePnlSummaryDeltas,
  subscribeValuationStorage,
} from '@/lib/valuation/storage'
import type { LocationSize, ParameterOverrides, PnlSummaryDeltas } from '@quiver/types'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

export function useValuationParameterOverrides(locationSize: LocationSize) {
  const subscribe = useCallback((cb: () => void) => subscribeValuationStorage(cb), [])
  const version = useSyncExternalStore(subscribe, getValuationStorageVersion, () => 0)
  const overrides = useMemo(() => {
    void version
    return loadParameterOverrides(locationSize)
  }, [locationSize, version])
  const setOverrides = useCallback(
    (next: ParameterOverrides) => {
      saveParameterOverrides(locationSize, next)
    },
    [locationSize],
  )
  return { overrides, setOverrides, version }
}

export function useValuationPnlSummary(locationSize: LocationSize) {
  const subscribe = useCallback((cb: () => void) => subscribeValuationStorage(cb), [])
  const version = useSyncExternalStore(subscribe, getValuationStorageVersion, () => 0)
  const stored = useMemo(() => {
    void version
    return loadPnlSummaryDeltas(locationSize)
  }, [locationSize, version])
  const setPnl = useCallback(
    (next: PnlSummaryDeltas) => {
      savePnlSummaryDeltas(locationSize, next)
    },
    [locationSize],
  )
  return { stored, setPnl, version }
}

export function useValuationEpaMultipliers() {
  const subscribe = useCallback((cb: () => void) => subscribeValuationStorage(cb), [])
  const version = useSyncExternalStore(subscribe, getValuationStorageVersion, () => 0)
  const multipliers = useMemo(() => {
    void version
    return loadEpaMultipliers()
  }, [version])
  const setMultipliers = useCallback((next: number[]) => {
    saveEpaMultipliers(next)
  }, [])
  return { multipliers, setMultipliers, version }
}
