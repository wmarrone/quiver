import {
  getValuationStorageVersion,
  loadEpaMultipliers,
  loadOverrides,
  loadPnlSummaryState,
  saveEpaMultipliers,
  saveOverrides,
  savePnlSummaryState,
  subscribeValuationStorage,
} from '@/lib/valuation/storage'
import type { LocationSize, Overrides, PnlSummaryState } from '@quiver/types'
import { useCallback, useMemo, useSyncExternalStore } from 'react'

function overridesStorageKey(locationSize: LocationSize): string {
  return `valuation_overrides_${locationSize}`
}

function pnlStorageKey(locationSize: LocationSize): string {
  return `valuation_pnl_${locationSize}`
}

export function useValuationOverrides(locationSize: LocationSize) {
  const subscribe = useCallback((cb: () => void) => subscribeValuationStorage(cb), [])
  const getSnapshot = useCallback(() => {
    if (typeof window === 'undefined') return ''
    void getValuationStorageVersion()
    return window.localStorage.getItem(overridesStorageKey(locationSize)) ?? ''
  }, [locationSize])

  const raw = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const overrides = useMemo(() => loadOverrides(locationSize), [locationSize, raw])

  const setOverrides = useCallback(
    (next: Overrides) => {
      saveOverrides(locationSize, next)
    },
    [locationSize],
  )

  return { overrides, setOverrides }
}

export function useValuationPnlSummary(locationSize: LocationSize) {
  const subscribe = useCallback((cb: () => void) => subscribeValuationStorage(cb), [])
  const getSnapshot = useCallback(() => {
    if (typeof window === 'undefined') return ''
    void getValuationStorageVersion()
    return window.localStorage.getItem(pnlStorageKey(locationSize)) ?? ''
  }, [locationSize])

  const raw = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const stored = useMemo(() => loadPnlSummaryState(locationSize), [locationSize, raw])

  const setPnl = useCallback(
    (next: PnlSummaryState) => {
      savePnlSummaryState(locationSize, next)
    },
    [locationSize],
  )

  return { stored, setPnl }
}

export function useValuationEpaMultipliers() {
  const subscribe = useCallback((cb: () => void) => subscribeValuationStorage(cb), [])
  const getSnapshot = useCallback(() => {
    if (typeof window === 'undefined') return ''
    void getValuationStorageVersion()
    return window.localStorage.getItem('valuation_epa_multipliers') ?? ''
  }, [])

  const raw = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const multipliers = useMemo(() => loadEpaMultipliers(), [raw])

  const setMultipliers = useCallback((next: number[]) => {
    saveEpaMultipliers(next)
  }, [])

  return { multipliers, setMultipliers }
}
