import type {
  BullseyeBandId,
  BullseyeBandSummary,
  BullseyeComputeResponse,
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
  const config: ResolvedBullseyeConfig = resolveBullseyeConfig(input.configOverrides)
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
    let selectedError: 'over' | 'under' | null = null
    if (accum.over > accum.under) selectedError = 'over'
    else if (accum.under > accum.over) selectedError = 'under'
    else if (accum.over > 0) selectedError = 'over'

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
  const highlightSign = totalError === 0 ? null : (highlightBand?.selectedError ?? null)
  const ring =
    totalError === 0 || highlightBandId == null ? 0 : ringForError(totalError, config.breakpoints)

  return {
    inputLevelDbSpl: measurements.signalLevelDbSpl,
    targetRemUnit: measurements.targetRemUnit,
    frequencies: [...BULLSEYE_FREQUENCIES],
    measurements: {
      audiogram: toEarFreqMap(measurements.audiogram),
      targetRem: toEarFreqMap(measurements.targetRem),
      actualRem: toEarFreqMap(measurements.actualRem),
    },
    perFrequency,
    bands,
    highlight: {
      bandId: totalError === 0 ? null : highlightBandId,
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
      { 250: 60, 500: 65, 1000: 75, 1500: 80, 2000: 85, 3000: 88, 4000: 90, 6000: 92, 8000: 95 },
      { 250: 60, 500: 65, 1000: 75, 1500: 80, 2000: 85, 3000: 88, 4000: 90, 6000: 92, 8000: 95 },
    ),
    actualRem: freqValues(
      { 250: 59, 500: 64, 1000: 76, 1500: 78, 2000: 80, 3000: 82, 4000: 82, 6000: 84, 8000: 85 },
      { 250: 58, 500: 60, 1000: 72, 1500: 82, 2000: 88, 3000: 95, 4000: 105, 6000: 95, 8000: 90 },
    ),
    targetRemUnit: 'spl',
    signalLevelDbSpl: BULLSEYE_INPUT_LEVEL_DB_SPL,
  }
}
