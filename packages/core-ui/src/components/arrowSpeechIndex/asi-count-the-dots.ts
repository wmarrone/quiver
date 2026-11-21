import type {
  ArrowSpeechIndexBandAudibility,
  ArrowSpeechIndexConditionPlotCoordinates,
} from '@quiver/types'

import type { AudiogramSpeechDot, AudiogramSpeechThresholdPoint } from '../audiogram/audg-data.js'

export type CountTheDotsBandInput = Pick<
  ArrowSpeechIndexBandAudibility,
  'frequencyHz' | 'audibility' | 'importance' | 'speechSplDb' | 'thresholdSplDb' | 'source'
>

export type CountTheDot = AudiogramSpeechDot & {
  offScale?: boolean
}

export type CountTheDotsThresholdPoint = AudiogramSpeechThresholdPoint & {
  offScale?: boolean
}

export type CountTheDotsResult = {
  dots: CountTheDot[]
  thresholdCurve: CountTheDotsThresholdPoint[]
}

export const COUNT_THE_DOTS_TOTAL = 100

function isEligibleBand(band: CountTheDotsBandInput): boolean {
  return (
    band.source !== 'missing' &&
    band.importance != null &&
    band.importance > 0 &&
    band.audibility != null &&
    band.speechSplDb != null
  )
}

/** Better ear per band = higher audibility (tie: lower effective threshold). */
function pickBetterEarBand(
  left: CountTheDotsBandInput | undefined,
  right: CountTheDotsBandInput | undefined,
): CountTheDotsBandInput | null {
  const leftOk = left != null && isEligibleBand(left)
  const rightOk = right != null && isEligibleBand(right)
  if (leftOk && rightOk) {
    const leftAud = left.audibility ?? 0
    const rightAud = right.audibility ?? 0
    if (rightAud > leftAud) return right
    if (leftAud > rightAud) return left
    const leftTh = left.thresholdSplDb ?? Infinity
    const rightTh = right.thresholdSplDb ?? Infinity
    return rightTh < leftTh ? right : left
  }
  if (leftOk) return left
  if (rightOk) return right
  return null
}

function mergeBetterEarBands(
  leftBands: readonly CountTheDotsBandInput[],
  rightBands: readonly CountTheDotsBandInput[],
): CountTheDotsBandInput[] {
  const leftByFreq = new Map(leftBands.map((b) => [b.frequencyHz, b]))
  const rightByFreq = new Map(rightBands.map((b) => [b.frequencyHz, b]))
  const frequencies = new Set([...leftByFreq.keys(), ...rightByFreq.keys()])
  const merged: CountTheDotsBandInput[] = []
  for (const frequencyHz of frequencies) {
    const band = pickBetterEarBand(leftByFreq.get(frequencyHz), rightByFreq.get(frequencyHz))
    if (band != null) merged.push(band)
  }
  return merged.sort((a, b) => a.frequencyHz - b.frequencyHz)
}

/**
 * Projects server-computed dB HL speech-dot and effective-threshold coordinates
 * onto the audiogram overlay without any browser-side reference offset table.
 * When `plotCoordinates` is absent (for example against an older API image),
 * returns empty arrays rather than recomputing locally.
 */
export function buildCountTheDots(params: {
  plotCoordinates?: ArrowSpeechIndexConditionPlotCoordinates | null
}): CountTheDotsResult {
  const coords = params.plotCoordinates
  if (coords == null) {
    return { dots: [], thresholdCurve: [] }
  }
  return {
    dots: coords.dots.map((dot) => ({
      frequencyHz: dot.frequencyHz,
      levelDbHl: dot.levelDbHl,
      audible: dot.audible,
      offScale: dot.offScale,
    })),
    thresholdCurve: coords.thresholdCurve.map((pt) => ({
      frequencyHz: pt.frequencyHz,
      levelDbHl: pt.levelDbHl,
      offScale: pt.offScale,
    })),
  }
}

/** Summed band audibility weighted by importance — engine reference (0–1). */
export function bandSummedAudibility(bands: readonly CountTheDotsBandInput[]): number {
  const eligible = bands.filter(
    (b) => b.source !== 'missing' && b.importance != null && b.importance > 0,
  )
  const importanceSum = eligible.reduce((sum, b) => sum + (b.importance ?? 0), 0)
  if (importanceSum <= 0) return 0
  const weighted = eligible.reduce(
    (sum, b) => sum + (b.importance ?? 0) * Math.max(0, Math.min(1, b.audibility ?? 0)),
    0,
  )
  return weighted / importanceSum
}

export function bandSummedAudibilityBetterEar(
  leftBands: readonly CountTheDotsBandInput[],
  rightBands: readonly CountTheDotsBandInput[],
): number {
  return bandSummedAudibility(mergeBetterEarBands(leftBands, rightBands))
}

export function audibleDotFraction(dots: readonly AudiogramSpeechDot[]): number {
  if (dots.length === 0) return 0
  return dots.filter((d) => d.audible).length / dots.length
}
