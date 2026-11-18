import type {
  BullseyeBandId,
  BullseyeBandSummary,
  BullseyeComputeResponse,
  BullseyeDefaultChart,
  BullseyeEarCalc,
  BullseyeSign,
} from '@quiver/types'

import {
  BULLSEYE_BANDS,
  BULLSEYE_FREQUENCIES,
  BULLSEYE_INPUT_LEVEL_DB_SPL,
  bandIdForFrequency,
  resolveBullseyeConfig,
  type BullseyeFrequency,
  type ResolvedBullseyeConfig,
} from './bullseyeConfig'
import {
  toAudiogramConvertedMap,
  toEarFreqMap,
  type BullseyeEarFreqValues,
  type BullseyeExtractedMeasurements,
} from './bullseyeMeasureExtract'

export type BullseyeEngineInput = {
  measurements: BullseyeExtractedMeasurements
  configOverrides?: {
    rings?: number
    breakpoints?: number[]
    weights?: Record<string, number>
  }
  /** Platform chart used when the request omits rings or breakpoints. */
  baseChart?: BullseyeDefaultChart
}

function calcEar(
  actual: number | undefined,
  target: number | undefined,
  normalizedWeight: number,
): BullseyeEarCalc {
  if (actual == null || target == null) {
    return { diff: null, absError: null, wtError: null, sign: null }
  }
  const diff = actual - target
  const absError = Math.abs(diff)
  const wtError = absError * normalizedWeight
  let sign: BullseyeSign
  if (diff > 0) sign = 'over'
  else if (diff < 0) sign = 'under'
  else sign = 'perfect'
  return { diff, absError, wtError, sign }
}

function ringForError(totalError: number, breakpoints: number[]): number {
  if (totalError <= 0) return 0
  for (let i = 0; i < breakpoints.length; i++) {
    if (totalError <= breakpoints[i]!) return i
  }
  return breakpoints.length
}

export function computeBullseye(input: BullseyeEngineInput): BullseyeComputeResponse {
  const config: ResolvedBullseyeConfig = resolveBullseyeConfig(
    input.configOverrides,
    input.baseChart,
  )
  const { measurements } = input

  let totalWeight = 0
  for (const freq of BULLSEYE_FREQUENCIES) {
    totalWeight += config.weights[freq] ?? 0
  }
  if (totalWeight === 0) totalWeight = 1

  const perFrequency: BullseyeComputeResponse['perFrequency'] = {}
  const bandAccum: Record<BullseyeBandId, { over: number; under: number }> = {
    low: { over: 0, under: 0 },
    mid: { over: 0, under: 0 },
    high: { over: 0, under: 0 },
  }

  for (const freq of BULLSEYE_FREQUENCIES) {
    const rawWeight = config.weights[freq] ?? 0
    const normalizedWeight = rawWeight / totalWeight
    const key = String(freq)

    const left = calcEar(
      measurements.actualRem.left[freq],
      measurements.targetRem.left[freq],
      normalizedWeight,
    )
    const right = calcEar(
      measurements.actualRem.right[freq],
      measurements.targetRem.right[freq],
      normalizedWeight,
    )

    perFrequency[key] = { normalizedWeight, left, right }

    const bandId = bandIdForFrequency(freq)
    if (bandId == null) continue

    if (left.sign === 'over' && left.wtError != null) bandAccum[bandId].over += left.wtError
    if (left.sign === 'under' && left.wtError != null) bandAccum[bandId].under += left.wtError
    if (right.sign === 'over' && right.wtError != null) bandAccum[bandId].over += right.wtError
    if (right.sign === 'under' && right.wtError != null) bandAccum[bandId].under += right.wtError
  }

  const bands = {} as Record<BullseyeBandId, BullseyeBandSummary>
  let highlightBandId: BullseyeBandId | null = null
  let bestTotal = -1

  for (const bandDef of BULLSEYE_BANDS) {
    const accum = bandAccum[bandDef.id]
    const total = accum.over + accum.under
    let selectedError: 'over' | 'under'
    if (accum.over > accum.under) selectedError = 'over'
    else if (accum.under > accum.over) selectedError = 'under'
    else selectedError = 'over'

    bands[bandDef.id] = {
      name: bandDef.name,
      minHz: bandDef.min,
      maxHz: bandDef.max,
      over: accum.over,
      under: accum.under,
      total,
      selectedError,
    }

    if (total > bestTotal) {
      bestTotal = total
      highlightBandId = bandDef.id
    }
  }

  const highlightBand = highlightBandId != null ? bands[highlightBandId] : null
  const totalError = highlightBand?.total ?? 0
  const highlightSign = highlightBand?.selectedError ?? null
  const ring = highlightBandId == null ? 0 : ringForError(totalError, config.breakpoints)

  return {
    inputLevelDbSpl: measurements.signalLevelDbSpl,
    targetRemUnit: measurements.targetRemUnit,
    frequencies: [...BULLSEYE_FREQUENCIES],
    measurements: {
      audiogram: toEarFreqMap(measurements.audiogram),
      targetRem: toEarFreqMap(measurements.targetRem),
      actualRem: toEarFreqMap(measurements.actualRem),
      reugGain: toEarFreqMap(measurements.reugGain),
      reagGain: toEarFreqMap(measurements.reagGain),
      reurSpl: toEarFreqMap(measurements.reurSpl),
      rearSpl: toEarFreqMap(measurements.rearSpl),
      ...(toAudiogramConvertedMap(measurements.audiogramConverted) != null
        ? { audiogramConverted: toAudiogramConvertedMap(measurements.audiogramConverted) }
        : {}),
    },
    targetProvenance: measurements.targetProvenance,
    perFrequency,
    bands,
    highlight: {
      bandId: highlightBandId,
      sign: highlightSign,
      ring,
      totalError,
    },
    chart: {
      rings: config.rings,
      breakpoints: config.breakpoints,
    },
  }
}

/** Prototype demo fixture for tests. */
export function prototypeBullseyeMeasurements(): BullseyeExtractedMeasurements {
  const freqValues = (
    left: Record<BullseyeFrequency, number>,
    right: Record<BullseyeFrequency, number>,
  ): BullseyeEarFreqValues => ({ left, right })

  return {
    audiogram: freqValues(
      { 250: 10, 500: 15, 1000: 25, 1500: 30, 2000: 40, 3000: 45, 4000: 55, 6000: 60, 8000: 65 },
      { 250: 15, 500: 20, 1000: 30, 1500: 35, 2000: 45, 3000: 50, 4000: 60, 6000: 65, 8000: 70 },
    ),
    targetRem: freqValues(
      {
        250: 1.5,
        500: 1.5,
        1000: 15.6,
        1500: 20,
        2000: 35.6,
        3000: 38,
        4000: 41.4,
        6000: 35,
        8000: 32,
      },
      {
        250: 0.4,
        500: 0.4,
        1000: 13.9,
        1500: 18,
        2000: 34.8,
        3000: 38,
        4000: 40.9,
        6000: 34,
        8000: 32,
      },
    ),
    actualRem: freqValues(
      {
        250: 0.1,
        500: 0.1,
        1000: 6.6,
        1500: 10,
        2000: 10.5,
        3000: 8,
        4000: -3.1,
        6000: 16,
        8000: 14,
      },
      {
        250: 0.8,
        500: 0.8,
        1000: 6.2,
        1500: 12,
        2000: 12,
        3000: 10,
        4000: 1.3,
        6000: 17,
        8000: 15,
      },
    ),
    reugGain: freqValues(
      {
        250: -1.1,
        500: -1.1,
        1000: -0.3,
        1500: 5,
        2000: 14.3,
        3000: 12,
        4000: 8.3,
        6000: -5.7,
        8000: -6,
      },
      {
        250: -2.5,
        500: -2.5,
        1000: -0.4,
        1500: 8,
        2000: 13.4,
        3000: 10,
        4000: 7.8,
        6000: -0.9,
        8000: -2,
      },
    ),
    reagGain: freqValues(
      {
        250: -1.0,
        500: -1.0,
        1000: 6.3,
        1500: 15,
        2000: 24.8,
        3000: 20,
        4000: 5.2,
        6000: 10.3,
        8000: 8,
      },
      {
        250: -1.7,
        500: -1.7,
        1000: 5.8,
        1500: 20,
        2000: 25.4,
        3000: 20,
        4000: 9.1,
        6000: 16.3,
        8000: 13,
      },
    ),
    reurSpl: { left: {}, right: {} },
    rearSpl: { left: {}, right: {} },
    targetRemUnit: 'gain',
    signalLevelDbSpl: BULLSEYE_INPUT_LEVEL_DB_SPL,
  }
}
