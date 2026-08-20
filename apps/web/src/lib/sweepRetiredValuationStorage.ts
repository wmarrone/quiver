/**
 * One-time cleanup of client-side acquisitions/valuation localStorage.
 * Remove after a release or two once browsers have flushed the keys.
 */
const LOCATION_SIZES = ['small', 'large', 'multi'] as const

const RETIRED_VALUATION_STORAGE_KEYS = [
  ...LOCATION_SIZES.map((size) => `valuation_overrides_${size}`),
  ...LOCATION_SIZES.map((size) => `valuation_pnl_${size}`),
  'valuation_epa_multipliers',
] as const

export function sweepRetiredValuationStorage(): void {
  if (typeof window === 'undefined') return
  for (const key of RETIRED_VALUATION_STORAGE_KEYS) {
    window.localStorage.removeItem(key)
  }
}
