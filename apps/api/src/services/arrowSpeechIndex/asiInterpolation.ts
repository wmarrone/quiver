import type { ArrowSpeechIndexBandSource } from '@quiver/types'

export type FreqLevelPoint = {
  frequencyHz: number
  levelDb: number
}

export type ResolvedLevel = {
  valueDb: number | null
  source: ArrowSpeechIndexBandSource
}

/** Max relative frequency delta for snapping a test point to a band center (in-range only). */
export const ASI_FREQUENCY_MATCH_TOLERANCE = 0.06

function log10(x: number): number {
  return Math.log10(x)
}

function pointNearFrequency(
  points: FreqLevelPoint[],
  targetHz: number,
): FreqLevelPoint | undefined {
  const exact = points.find((p) => p.frequencyHz === targetHz)
  if (exact != null) return exact
  return points.find((p) => Math.abs(p.frequencyHz - targetHz) < 1)
}

function nearestWithinTolerance(
  points: FreqLevelPoint[],
  targetHz: number,
  tolerance: number,
): FreqLevelPoint | undefined {
  if (points.length === 0 || targetHz <= 0) return undefined
  let best: FreqLevelPoint | undefined
  let bestDist = Infinity
  for (const pt of points) {
    const relDist = Math.abs(pt.frequencyHz - targetHz) / targetHz
    if (relDist <= tolerance && relDist < bestDist) {
      best = pt
      bestDist = relDist
    }
  }
  return best
}

/**
 * Resolve a level at targetHz from raw frequency points.
 * - measured: exact/near match or nearest within ASI tolerance (in tested range only)
 * - interpolated: log-frequency linear between bracketing measured points (in-range only)
 * - missing: outside tested range or no usable points
 */
export function resolveLevelAtFrequency(points: FreqLevelPoint[], targetHz: number): ResolvedLevel {
  if (points.length === 0 || targetHz <= 0) {
    return { valueDb: null, source: 'missing' }
  }

  const sorted = [...points].sort((a, b) => a.frequencyHz - b.frequencyHz)
  const minHz = sorted[0]!.frequencyHz
  const maxHz = sorted[sorted.length - 1]!.frequencyHz

  const near = pointNearFrequency(points, targetHz)
  if (near != null) {
    return { valueDb: near.levelDb, source: 'measured' }
  }

  const nearest = nearestWithinTolerance(points, targetHz, ASI_FREQUENCY_MATCH_TOLERANCE)
  if (nearest != null) {
    if (targetHz >= minHz && targetHz <= maxHz) {
      return { valueDb: nearest.levelDb, source: 'measured' }
    }
    // Snap to outermost measured point within tolerance (e.g. 3000 Hz test → 3150 center).
    if (targetHz > maxHz && nearest.frequencyHz === maxHz) {
      return { valueDb: nearest.levelDb, source: 'measured' }
    }
    if (targetHz < minHz && nearest.frequencyHz === minHz) {
      return { valueDb: nearest.levelDb, source: 'measured' }
    }
  }

  if (targetHz < minHz || targetHz > maxHz) {
    return { valueDb: null, source: 'missing' }
  }

  for (let i = 0; i < sorted.length - 1; i++) {
    const lo = sorted[i]!
    const hi = sorted[i + 1]!
    if (targetHz >= lo.frequencyHz && targetHz <= hi.frequencyHz) {
      if (targetHz === lo.frequencyHz) {
        return { valueDb: lo.levelDb, source: 'measured' }
      }
      if (targetHz === hi.frequencyHz) {
        return { valueDb: hi.levelDb, source: 'measured' }
      }
      const logLo = log10(lo.frequencyHz)
      const logHi = log10(hi.frequencyHz)
      const logTarget = log10(targetHz)
      const span = logHi - logLo
      if (span === 0) {
        return { valueDb: lo.levelDb, source: 'measured' }
      }
      const t = (logTarget - logLo) / span
      const valueDb = lo.levelDb + t * (hi.levelDb - lo.levelDb)
      return { valueDb, source: 'interpolated' }
    }
  }

  return { valueDb: null, source: 'missing' }
}

/** Log-frequency linear interpolation (in-range only; no extrapolation). */
export function interpAtLogFreq(points: FreqLevelPoint[], targetHz: number): number | undefined {
  const resolved = resolveLevelAtFrequency(points, targetHz)
  return resolved.valueDb ?? undefined
}
