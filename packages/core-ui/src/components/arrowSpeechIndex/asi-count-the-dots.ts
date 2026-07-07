import type { ArrowSpeechIndexBandAudibility } from '@quiver/types'

import type { AudiogramSpeechDot, AudiogramSpeechThresholdPoint } from '../audiogram/audg-data.js'

/** RETSPL (dB) for one-third-octave centers — mirrors API Table 3 (visualization only). */
const THIRD_OCTAVE_RETSPL: Record<number, number> = {
  160: 31.5,
  200: 20.0,
  250: 13.5,
  315: 10.5,
  400: 8.5,
  500: 7.5,
  630: 6.5,
  800: 5.5,
  1000: 5.5,
  1250: 4.5,
  1600: 4.0,
  2000: 4.0,
  2500: 3.5,
  3150: 3.5,
  4000: 3.5,
  5000: 3.5,
  6300: 3.5,
  8000: 3.5,
}

/** Half of the ANSI SII 30 dB audibility range per band. */
const SPEECH_BAND_HALF_RANGE_DB = 15

export type CountTheDotsBandInput = Pick<
  ArrowSpeechIndexBandAudibility,
  'frequencyHz' | 'audibility' | 'importance' | 'speechSplDb' | 'thresholdSplDb' | 'source'
>

export type CountTheDot = AudiogramSpeechDot & {
  bandFrequencyHz: number
}

export type CountTheDotsResult = {
  dots: AudiogramSpeechDot[]
  thresholdCurve: AudiogramSpeechThresholdPoint[]
}

export const COUNT_THE_DOTS_TOTAL = 100

function retsplForFrequency(frequencyHz: number): number {
  return THIRD_OCTAVE_RETSPL[frequencyHz] ?? 5.5
}

function isEligibleBand(band: CountTheDotsBandInput): boolean {
  return (
    band.source !== 'missing' &&
    band.importance != null &&
    band.importance > 0 &&
    band.audibility != null &&
    band.speechSplDb != null
  )
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

/**
 * Effective (masked) disturbance level in dB SPL, recovered from the engine's audibility.
 * The engine computes audibility K = clamp((E - D + 15)/30) with level distortion L = 1 for
 * normal-effort speech, so D = E + 15 - 30·K. A speech dot is audible when its level ≥ D,
 * which makes each band's audible-dot fraction equal the band audibility (and the total
 * audible fraction equal the binaural ASI headline).
 */
function effectiveDisturbanceSpl(band: CountTheDotsBandInput): number {
  const audibility = clamp01(band.audibility ?? 0)
  return band.speechSplDb! + SPEECH_BAND_HALF_RANGE_DB - 2 * SPEECH_BAND_HALF_RANGE_DB * audibility
}

/** Better ear per band = higher audibility (tie: lower effective threshold). */
function pickBetterEarBand(
  left: CountTheDotsBandInput | undefined,
  right: CountTheDotsBandInput | undefined,
): CountTheDotsBandInput | null {
  const leftOk = left != null && isEligibleBand(left)
  const rightOk = right != null && isEligibleBand(right)
  if (leftOk && rightOk) {
    const leftAud = left!.audibility ?? 0
    const rightAud = right!.audibility ?? 0
    if (rightAud > leftAud) return right!
    if (leftAud > rightAud) return left!
    const leftTh = left!.thresholdSplDb ?? Infinity
    const rightTh = right!.thresholdSplDb ?? Infinity
    return rightTh < leftTh ? right! : left!
  }
  if (leftOk) return left!
  if (rightOk) return right!
  return null
}

function mergeBetterEarBands(
  leftBands: CountTheDotsBandInput[],
  rightBands: CountTheDotsBandInput[],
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
 * Data-driven count-the-dots: ~100 dots distributed by band importance over each
 * band's speech range [E-15, E+15] dB SPL. A dot is audible when its level is at or above
 * the band's effective (masked) disturbance level, so the audible fraction per band equals
 * the engine audibility and the total tracks the binaural ASI.
 */
export function buildCountTheDots(params: {
  leftBands: CountTheDotsBandInput[]
  rightBands: CountTheDotsBandInput[]
  totalDots?: number
}): CountTheDotsResult {
  const { leftBands, rightBands, totalDots = COUNT_THE_DOTS_TOTAL } = params
  const eligible = mergeBetterEarBands(leftBands, rightBands)
  if (eligible.length === 0) {
    return { dots: [], thresholdCurve: [] }
  }

  const importanceSum = eligible.reduce((sum, b) => sum + (b.importance ?? 0), 0)
  if (importanceSum <= 0) {
    return { dots: [], thresholdCurve: [] }
  }

  const thresholdCurve: AudiogramSpeechThresholdPoint[] = eligible.map((band) => ({
    frequencyHz: band.frequencyHz,
    levelDbHl: effectiveDisturbanceSpl(band) - retsplForFrequency(band.frequencyHz),
  }))

  const dots: AudiogramSpeechDot[] = []
  let assigned = 0

  for (let i = 0; i < eligible.length; i++) {
    const band = eligible[i]!
    const importance = band.importance ?? 0
    const isLast = i === eligible.length - 1
    const bandDotCount = isLast
      ? totalDots - assigned
      : Math.round((totalDots * importance) / importanceSum)
    assigned += bandDotCount
    if (bandDotCount <= 0) continue

    const speechSpl = band.speechSplDb!
    const disturbanceSpl = effectiveDisturbanceSpl(band)
    const lowSpl = speechSpl - SPEECH_BAND_HALF_RANGE_DB
    const highSpl = speechSpl + SPEECH_BAND_HALF_RANGE_DB
    const logCenter = Math.log10(band.frequencyHz)

    for (let d = 0; d < bandDotCount; d++) {
      const t = bandDotCount <= 1 ? 0.5 : d / (bandDotCount - 1)
      const levelSpl = lowSpl + t * (highSpl - lowSpl)
      const levelDbHl = levelSpl - retsplForFrequency(band.frequencyHz)
      const jitter = ((d % 3) - 1) * 0.006
      dots.push({
        frequencyHz: 10 ** (logCenter + jitter),
        levelDbHl,
        audible: levelSpl >= disturbanceSpl,
      })
    }
  }

  return { dots, thresholdCurve }
}

/** Summed band audibility weighted by importance — engine reference (0–1). */
export function bandSummedAudibility(bands: CountTheDotsBandInput[]): number {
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
  leftBands: CountTheDotsBandInput[],
  rightBands: CountTheDotsBandInput[],
): number {
  return bandSummedAudibility(mergeBetterEarBands(leftBands, rightBands))
}

export function audibleDotFraction(dots: AudiogramSpeechDot[]): number {
  if (dots.length === 0) return 0
  return dots.filter((d) => d.audible).length / dots.length
}
