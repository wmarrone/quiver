import {
  BULLSEYE_FALLBACK_CHART,
  BULLSEYE_RING_MAX,
  BULLSEYE_RING_MIN,
  resizeBreakpoints,
  type BullseyeBandId,
  type BullseyeDefaultChart,
} from '@quiver/types'

export const BULLSEYE_FREQUENCIES = [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000] as const

export type BullseyeFrequency = (typeof BULLSEYE_FREQUENCIES)[number]

/**
 * Default per-frequency weights. Source: the average-speech band-importance function in
 * ANSI S3.5-1997 (R2007) Table 3 (one-third-octave bands), regrouped onto the nine Bullseye
 * frequencies. Each weight is the sum of the Table 3 bands assigned to it; the 630 Hz band is
 * split evenly between 500 and 1000 Hz:
 *
 *   250 Hz  = 160 + 200 + 250
 *   500 Hz  = 315 + 400 + 500 + half of 630
 *   1000 Hz = half of 630 + 800 + 1000
 *   1500 Hz = 1250 + 1600
 *   2000 Hz = 2000
 *   3000 Hz = 2500 + 3150
 *   4000 Hz = 4000
 *   6000 Hz = 5000 + 6300
 *   8000 Hz = 8000
 *
 * The weights sum to 1.0. The grouping is pinned to `SII_THIRD_OCTAVE_BAND_TABLE` in
 * `bullseyeConfig.test.ts`, so a change to either side fails there.
 */
export const BULLSEYE_DEFAULT_WEIGHTS: Record<BullseyeFrequency, number> = {
  250: 0.0328,
  500: 0.16335,
  1000: 0.18555,
  1500: 0.1726,
  2000: 0.0898,
  3000: 0.1712,
  4000: 0.0771,
  6000: 0.0891,
  8000: 0.0185,
}

export const BULLSEYE_BANDS: ReadonlyArray<{
  id: BullseyeBandId
  name: string
  min: number
  max: number
}> = [
  { id: 'low', name: 'Low Frequency', min: 250, max: 750 },
  { id: 'mid', name: 'Medium Frequency', min: 1000, max: 2000 },
  { id: 'high', name: 'High Frequency', min: 3000, max: 8000 },
]

export const BULLSEYE_DEFAULT_RINGS = BULLSEYE_FALLBACK_CHART.rings
export const BULLSEYE_DEFAULT_BREAKPOINTS = [...BULLSEYE_FALLBACK_CHART.breakpoints]
export const BULLSEYE_INPUT_LEVEL_DB_SPL = 65

export type ResolvedBullseyeConfig = {
  rings: number
  breakpoints: number[]
  weights: Record<BullseyeFrequency, number>
}

export function resolveBullseyeConfig(
  overrides?: {
    rings?: number
    breakpoints?: number[]
    weights?: Record<string, number>
  },
  base?: BullseyeDefaultChart,
): ResolvedBullseyeConfig {
  const seed = base ?? BULLSEYE_FALLBACK_CHART
  const rings = clampInt(overrides?.rings ?? seed.rings, BULLSEYE_RING_MIN, BULLSEYE_RING_MAX)
  const breakpoints = resizeBreakpoints(
    overrides?.breakpoints ?? [...seed.breakpoints],
    rings,
    seed,
  )

  const weights = { ...BULLSEYE_DEFAULT_WEIGHTS }
  if (overrides?.weights != null) {
    for (const freq of BULLSEYE_FREQUENCIES) {
      const key = String(freq)
      const val = overrides.weights[key] ?? overrides.weights[freq]
      if (typeof val === 'number' && Number.isFinite(val)) {
        weights[freq] = val
      }
    }
  }

  return { rings, breakpoints, weights }
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.round(value)))
}

export function bandIdForFrequency(freq: number): BullseyeBandId | null {
  for (const band of BULLSEYE_BANDS) {
    if (freq >= band.min && freq <= band.max) return band.id
  }
  return null
}
