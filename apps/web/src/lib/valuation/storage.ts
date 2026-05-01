import type {
  LocationSize,
  ParameterOverrides,
  PnlSummaryDeltas,
  ValuationStorageSnapshot,
} from '@quiver/types'

export const VALUATION_STORAGE_EVENT = 'valuation:storage' as const

export type ValuationStorageEventDetail = { key: string }

export const DEFAULT_EPA_MULTIPLIERS: readonly number[] = [5, 6, 7, 8, 9, 10]

function parameterKey(locationSize: LocationSize): string {
  return `parameter_${locationSize}`
}

function pnlKey(locationSize: LocationSize): string {
  return `pnlsummary_${locationSize}`
}

const EPA_KEY = 'epaMultipliers'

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

function loadParameterOverridesFromStorageKey(key: string): ParameterOverrides | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(key)
  if (raw == null || raw === '') return null
  return parseNumericRecord(raw)
}

function parseNumericRecord(raw: string | null): ParameterOverrides {
  if (raw == null || raw === '') return {}
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    const out: ParameterOverrides = {}
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[Number(k)] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

function stringifyNumericRecord(o: ParameterOverrides): string {
  return JSON.stringify(o)
}

export function loadParameterOverrides(locationSize: LocationSize): ParameterOverrides {
  if (typeof window === 'undefined') return {}
  return parseNumericRecord(window.localStorage.getItem(parameterKey(locationSize)))
}

export function saveParameterOverrides(
  locationSize: LocationSize,
  overrides: ParameterOverrides,
): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(parameterKey(locationSize), stringifyNumericRecord(overrides))
  broadcastValuationStorage(parameterKey(locationSize))
}

export function clearParameterOverrides(locationSize: LocationSize): void {
  if (typeof window === 'undefined') return
  window.localStorage.removeItem(parameterKey(locationSize))
  broadcastValuationStorage(parameterKey(locationSize))
}

function parsePnl(raw: string | null): PnlSummaryDeltas | null {
  if (raw == null || raw === '') return null
  try {
    const o = JSON.parse(raw) as Record<string, unknown>
    const nums = (k: keyof PnlSummaryDeltas): number => {
      const v = o[String(k)]
      return typeof v === 'number' && Number.isFinite(v) ? v : 0
    }
    return {
      1: nums(1),
      2: nums(2),
      4: nums(4),
      5: nums(5),
      6: nums(6),
      7: nums(7),
      10: nums(10),
      12: nums(12),
    }
  } catch {
    return null
  }
}

export function loadPnlSummaryDeltas(locationSize: LocationSize): PnlSummaryDeltas | null {
  if (typeof window === 'undefined') return null
  return parsePnl(window.localStorage.getItem(pnlKey(locationSize)))
}

export function savePnlSummaryDeltas(locationSize: LocationSize, deltas: PnlSummaryDeltas): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(pnlKey(locationSize), JSON.stringify(deltas))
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

export function loadFullSnapshot(): ValuationStorageSnapshot {
  const nullSnap: ValuationStorageSnapshot = {
    parameter_small: null,
    parameter_large: null,
    parameter_multi: null,
    pnlsummary_small: null,
    pnlsummary_large: null,
    pnlsummary_multi: null,
    epaMultipliers: null,
  }
  if (typeof window === 'undefined') return nullSnap
  return {
    parameter_small: loadParameterOverridesFromStorageKey('parameter_small'),
    parameter_large: loadParameterOverridesFromStorageKey('parameter_large'),
    parameter_multi: loadParameterOverridesFromStorageKey('parameter_multi'),
    pnlsummary_small: parsePnl(window.localStorage.getItem('pnlsummary_small')),
    pnlsummary_large: parsePnl(window.localStorage.getItem('pnlsummary_large')),
    pnlsummary_multi: parsePnl(window.localStorage.getItem('pnlsummary_multi')),
    epaMultipliers: (() => {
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

/** For tests / useSyncExternalStore: monotonic version bump on any valuation storage write. */
export function getValuationStorageVersion(): number {
  return version
}

export function subscribeValuationStorage(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const onCustom = () => cb()
  const onStorage = (ev: StorageEvent) => {
    if (
      ev.key != null &&
      (ev.key.startsWith('parameter_') || ev.key.startsWith('pnlsummary_') || ev.key === EPA_KEY)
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
