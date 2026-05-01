import type {
  LocationSize,
  Overrides,
  PnlSummaryState,
  ValuationStorageSnapshotV2,
} from '@quiver/types'

export const VALUATION_STORAGE_EVENT = 'valuation:storage' as const

export type ValuationStorageEventDetail = { key: string }

export const DEFAULT_EPA_MULTIPLIERS: readonly number[] = [5, 6, 7, 8, 9, 10]

const EPA_KEY = 'valuation_epa_multipliers'

function overridesKey(locationSize: LocationSize): string {
  return `valuation_overrides_${locationSize}`
}

function pnlKey(locationSize: LocationSize): string {
  return `valuation_pnl_${locationSize}`
}

let version = 0

function bumpVersion() {
  version += 1
}

export function broadcastValuationStorage(key: string): void {
  if (typeof window === 'undefined') return
  bumpVersion()
  window.dispatchEvent(
    new CustomEvent<ValuationStorageEventDetail>(VALUATION_STORAGE_EVENT, { detail: { key } }),
  )
}

function parseOverrides(raw: string | null): Overrides {
  if (raw == null || raw === '') return {}
  try {
    return JSON.parse(raw) as Overrides
  } catch {
    return {}
  }
}

export function loadOverrides(locationSize: LocationSize): Overrides {
  if (typeof window === 'undefined') return {}
  return parseOverrides(window.localStorage.getItem(overridesKey(locationSize)))
}

export function saveOverrides(locationSize: LocationSize, overrides: Overrides): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(overridesKey(locationSize), JSON.stringify(overrides))
  broadcastValuationStorage(overridesKey(locationSize))
}

export function clearOverrides(locationSize: LocationSize): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(overridesKey(locationSize))
  broadcastValuationStorage(overridesKey(locationSize))
}

function parsePnl(raw: string | null): PnlSummaryState | null {
  if (raw == null || raw === '') return null
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    if (o.improvement != null && o.proForma != null) {
      return o as PnlSummaryState
    }
    return null
  } catch {
    return null
  }
}

export function loadPnlSummaryState(locationSize: LocationSize): PnlSummaryState | null {
  if (typeof window === 'undefined') return null
  return parsePnl(window.localStorage.getItem(pnlKey(locationSize)))
}

export function savePnlSummaryState(locationSize: LocationSize, state: PnlSummaryState): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(pnlKey(locationSize), JSON.stringify(state))
  broadcastValuationStorage(pnlKey(locationSize))
}

export function loadEpaMultipliers(): number[] {
  if (typeof window === 'undefined') return [...DEFAULT_EPA_MULTIPLIERS]
  const raw = window.localStorage.getItem(EPA_KEY)
  if (raw == null || raw === '') return [...DEFAULT_EPA_MULTIPLIERS]
  try {
    const arr = JSON.parse(raw) as unknown
    if (!Array.isArray(arr)) return [...DEFAULT_EPA_MULTIPLIERS]
    const nums = arr.filter(
      (x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0,
    )
    return nums.length > 0 ? nums : [...DEFAULT_EPA_MULTIPLIERS]
  } catch {
    return [...DEFAULT_EPA_MULTIPLIERS]
  }
}

export function saveEpaMultipliers(multipliers: number[]): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(EPA_KEY, JSON.stringify(multipliers))
  broadcastValuationStorage(EPA_KEY)
}

export function loadFullSnapshot(): ValuationStorageSnapshotV2 {
  const nullSnap: ValuationStorageSnapshotV2 = {
    valuation_overrides_small: null,
    valuation_overrides_large: null,
    valuation_overrides_multi: null,
    valuation_pnl_small: null,
    valuation_pnl_large: null,
    valuation_pnl_multi: null,
    valuation_epa_multipliers: null,
  }
  if (typeof window === 'undefined') return nullSnap
  const readOverrides = (sz: LocationSize) => {
    const raw = window.localStorage.getItem(overridesKey(sz))
    if (raw == null) return null
    try {
      return JSON.parse(raw) as Overrides
    } catch {
      return null
    }
  }
  return {
    valuation_overrides_small: readOverrides('small'),
    valuation_overrides_large: readOverrides('large'),
    valuation_overrides_multi: readOverrides('multi'),
    valuation_pnl_small: parsePnl(window.localStorage.getItem(pnlKey('small'))),
    valuation_pnl_large: parsePnl(window.localStorage.getItem(pnlKey('large'))),
    valuation_pnl_multi: parsePnl(window.localStorage.getItem(pnlKey('multi'))),
    valuation_epa_multipliers: (() => {
      const raw = window.localStorage.getItem(EPA_KEY)
      if (raw == null) return null
      try {
        return JSON.parse(raw) as number[]
      } catch {
        return null
      }
    })(),
  }
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function openValuationStorageInspector(): void {
  if (typeof window === 'undefined') return
  const w = window.open('', '_blank', 'width=720,height=640')
  if (w == null) return
  const body = escapeHtml(JSON.stringify(loadFullSnapshot(), null, 2))
  w.document.write(
    `<!DOCTYPE html><html><head><title>Valuation storage</title></head><body><pre style="font:12px ui-monospace; padding:16px; white-space:pre-wrap;">${body}</pre></body></html>`,
  )
  w.document.close()
}

export function getValuationStorageVersion(): number {
  return version
}

export function subscribeValuationStorage(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onCustom = () => cb()
  const onStorage = (ev: StorageEvent) => {
    if (
      ev.key != null &&
      (ev.key.startsWith('valuation_overrides_') ||
        ev.key.startsWith('valuation_pnl_') ||
        ev.key === EPA_KEY)
    ) {
      bumpVersion()
      cb()
    }
  }
  window.addEventListener(VALUATION_STORAGE_EVENT, onCustom as EventListener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(VALUATION_STORAGE_EVENT, onCustom as EventListener)
    window.removeEventListener('storage', onStorage)
  }
}
