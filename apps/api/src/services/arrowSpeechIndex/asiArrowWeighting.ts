import type { ArrowSpeechIndexBandSource } from '@quiver/types'

import type { GenericSiiBandResult } from './siiEngine'

export type ArrowImportanceOverlayOptions = {
  /** Multiplier applied to interpolated band importance (default 1). */
  interpolatedWeight?: number
  /** Multiplier applied to measured band importance (default 1). */
  measuredWeight?: number
}

const DEFAULT_OVERLAY: Required<ArrowImportanceOverlayOptions> = {
  interpolatedWeight: 1,
  measuredWeight: 1,
}

/**
 * Apply Arrow importance overlay w_i to band results, then renormalize effective importance
 * so the covered bands still sum to their pre-overlay total (identity when all weights are 1).
 */
export function applyArrowImportanceOverlay(
  bands: GenericSiiBandResult[],
  options?: ArrowImportanceOverlayOptions,
): GenericSiiBandResult[] {
  const opts = { ...DEFAULT_OVERLAY, ...options }
  if (opts.interpolatedWeight === 1 && opts.measuredWeight === 1) {
    return bands
  }

  return bands.map((band) => {
    const sourceWeight =
      band.thresholdSource === 'measured' ? opts.measuredWeight : opts.interpolatedWeight
    const effectiveImportance = band.importance * sourceWeight
    return {
      ...band,
      effectiveImportance,
      weightedAudibility: effectiveImportance * band.audibility,
    }
  })
}

export function importanceMultiplierForSource(
  source: ArrowSpeechIndexBandSource,
  options?: ArrowImportanceOverlayOptions,
): number {
  const opts = { ...DEFAULT_OVERLAY, ...options }
  if (source === 'measured') return opts.measuredWeight
  if (source === 'interpolated') return opts.interpolatedWeight
  return 1
}
