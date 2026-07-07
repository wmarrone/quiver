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

/**
 * Count-the-dots speech-banana centerline in dB HL (conversational speech presentation).
 * Fixed clinical template — keeps the dot cloud in the audiogram's speech region so a dot's
 * audibility is judged against the (better-ear, aided) threshold line, per Mueller-Killion.
 */
const SPEECH_BANANA_CENTER_HL: Record<number, number> = {
  160: 26,
  200: 26,
  250: 26,
  315: 26,
  400: 27,
  500: 27,
  630: 28,
  800: 29,
  1000: 29,
  1250: 30,
  1600: 30,
  2000: 31,
  2500: 31,
  3150: 31,
  4000: 31,
  5000: 30,
  6300: 29,
  8000: 28,
}

/** Half of the ~32 dB speech dynamic range represented by the dot cloud. */
const SPEECH_BANANA_HALF_RANGE_DB = 16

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

function bananaCenterHl(frequencyHz: number): number {
  return SPEECH_BANANA_CENTER_HL[frequencyHz] ?? 29
}

function isEligibleBand(band: CountTheDotsBandInput): boolean {
  return (
    band.source !== 'missing' &&
    band.importance != null &&
    band.importance > 0 &&
    band.thresholdSplDb != null
  )
}

/** Better ear per band = lower effective threshold (ties: higher audibility). */
function pickBetterEarBand(
  left: CountTheDotsBandInput | undefined,
  right: CountTheDotsBandInput | undefined,
): CountTheDotsBandInput | null {
  const leftOk = left != null && isEligibleBand(left)
  const rightOk = right != null && isEligibleBand(right)
  if (leftOk && rightOk) {
    const leftTh = left!.thresholdSplDb ?? Infinity
    const rightTh = right!.thresholdSplDb ?? Infinity
    if (rightTh < leftTh) return right!
    if (leftTh < rightTh) return left!
    const leftAud = left!.audibility ?? 0
    const rightAud = right!.audibility ?? 0
    return rightAud > leftAud ? right! : left!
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
 * Classic count-the-dots: ~100 dots forming a fixed speech banana (dB HL), weighted by
 * band importance. A dot is audible when it sits below (louder than) the better-ear
 * effective threshold line — the same dashed line drawn on the chart.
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
    levelDbHl: band.thresholdSplDb! - retsplForFrequency(band.frequencyHz),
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

    const thresholdHl = band.thresholdSplDb! - retsplForFrequency(band.frequencyHz)
    const centerHl = bananaCenterHl(band.frequencyHz)
    const topHl = centerHl - SPEECH_BANANA_HALF_RANGE_DB
    const bottomHl = centerHl + SPEECH_BANANA_HALF_RANGE_DB

    // Two sub-columns when the band is dot-dense, so the banana reads as a cloud not a line.
    const columns = bandDotCount > 6 ? 2 : 1
    const logCenter = Math.log10(band.frequencyHz)

    for (let d = 0; d < bandDotCount; d++) {
      const column = d % columns
      const rowIndex = Math.floor(d / columns)
      const rowsInColumn = Math.ceil((bandDotCount - column) / columns)
      const t = rowsInColumn <= 1 ? 0.5 : rowIndex / (rowsInColumn - 1)
      const levelDbHl = topHl + t * (bottomHl - topHl)
      const columnOffset = columns === 1 ? 0 : column === 0 ? -0.012 : 0.012
      const frequencyHz = 10 ** (logCenter + columnOffset)
      dots.push({
        frequencyHz,
        levelDbHl,
        audible: levelDbHl >= thresholdHl,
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
