import type {
  ArrowSpeechIndexBandAudibility,
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexConditionKey,
  ArrowSpeechIndexConditionResult,
  ArrowSpeechIndexEarScore,
  ArrowSpeechIndexIssue,
  ArrowSpeechIndexPreviewResponse,
} from '@quiver/types'

import {
  ASI_CONDITION_LABELS,
  ASI_INPUT_LEVEL_DB_SPL,
  SII_OCTAVE_FREQUENCIES,
  type AsiConditionKey,
  type SiiOctaveFrequency,
} from './asiConfig'
import {
  buildBandInputsFromThresholdHl,
  computeBinauralSiiGlimpsing,
  computeMonauralSii,
  siiToPercent,
  type SiiBandResult,
} from './siiEngine'

export type AsiEarFreqValues = {
  left: Partial<Record<SiiOctaveFrequency, number>>
  right: Partial<Record<SiiOctaveFrequency, number>>
}

export type AsiExtractedMeasurements = {
  audiogram: AsiEarFreqValues
  targetRem: AsiEarFreqValues
  actualRem: AsiEarFreqValues
  signalLevelDbSpl: number
}

export type AsiEngineInput = {
  measurements: AsiExtractedMeasurements
  preview: ArrowSpeechIndexPreviewResponse
}

function hasAudiogramEar(values: AsiEarFreqValues, ear: 'left' | 'right'): boolean {
  return Object.keys(values[ear]).length > 0
}

function hasRemEar(values: AsiEarFreqValues, ear: 'left' | 'right'): boolean {
  return Object.keys(values[ear]).length > 0
}

function toEarScore(bands: SiiBandResult[] | null): ArrowSpeechIndexEarScore {
  if (bands == null || bands.length === 0) {
    return {
      percent: null,
      bands: SII_OCTAVE_FREQUENCIES.map((frequencyHz) => ({ frequencyHz, audibility: null })),
    }
  }
  const sii = bands.reduce((sum, b) => sum + b.weightedAudibility, 0)
  return {
    percent: siiToPercent(sii),
    bands: bands.map(
      (b): ArrowSpeechIndexBandAudibility => ({
        frequencyHz: b.frequencyHz,
        audibility: Math.round(b.audibility * 1000) / 1000,
      }),
    ),
  }
}

function computeEarSii(
  audiogram: AsiEarFreqValues,
  ear: 'left' | 'right',
  insertionGain?: AsiEarFreqValues,
): SiiBandResult[] | null {
  if (!hasAudiogramEar(audiogram, ear)) return null

  const thresholdHl: Partial<Record<SiiOctaveFrequency, number>> = {}
  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const val = audiogram[ear][freq]
    if (val != null) thresholdHl[freq] = val
  }

  const gainByFreq: Partial<Record<SiiOctaveFrequency, number>> = {}
  if (insertionGain != null) {
    for (const freq of SII_OCTAVE_FREQUENCIES) {
      const val = insertionGain[ear][freq]
      if (val != null) gainByFreq[freq] = val
    }
  }

  const inputs = buildBandInputsFromThresholdHl(thresholdHl, gainByFreq)
  if (inputs.length === 0) return null

  return computeMonauralSii(inputs).bands
}

function computeBinauralPercent(
  leftBands: SiiBandResult[] | null,
  rightBands: SiiBandResult[] | null,
): number | null {
  if (leftBands != null && rightBands != null) {
    return siiToPercent(computeBinauralSiiGlimpsing(leftBands, rightBands))
  }
  if (leftBands != null) {
    return siiToPercent(leftBands.reduce((s, b) => s + b.weightedAudibility, 0))
  }
  if (rightBands != null) {
    return siiToPercent(rightBands.reduce((s, b) => s + b.weightedAudibility, 0))
  }
  return null
}

function buildConditionResult(
  key: AsiConditionKey,
  measurements: AsiExtractedMeasurements,
  preview: ArrowSpeechIndexPreviewResponse,
): ArrowSpeechIndexConditionResult {
  const issueForCondition = preview.issues.find(
    (i: ArrowSpeechIndexIssue) => i.condition === key && i.severity === 'error',
  )

  let leftBands: SiiBandResult[] | null = null
  let rightBands: SiiBandResult[] | null = null

  if (key === 'unaided') {
    leftBands = computeEarSii(measurements.audiogram, 'left')
    rightBands = computeEarSii(measurements.audiogram, 'right')
  } else if (key === 'aidedToTarget') {
    leftBands = computeEarSii(measurements.audiogram, 'left', measurements.targetRem)
    rightBands = computeEarSii(measurements.audiogram, 'right', measurements.targetRem)
  } else {
    leftBands = computeEarSii(measurements.audiogram, 'left', measurements.actualRem)
    rightBands = computeEarSii(measurements.audiogram, 'right', measurements.actualRem)
  }

  const hasLeft = leftBands != null
  const hasRight = rightBands != null
  const available = hasLeft || hasRight

  let dataNeededReason: string | null = null
  if (!available) {
    dataNeededReason =
      issueForCondition?.message ?? 'Required data is not available for this condition.'
  }

  return {
    key,
    label: ASI_CONDITION_LABELS[key],
    available,
    dataNeededReason,
    perEar: {
      left: toEarScore(leftBands),
      right: toEarScore(rightBands),
    },
    binaural: { percent: computeBinauralPercent(leftBands, rightBands) },
  }
}

export function computeArrowSpeechIndex(input: AsiEngineInput): ArrowSpeechIndexComputeResponse {
  const conditions = {
    unaided: buildConditionResult('unaided', input.measurements, input.preview),
    aidedToTarget: buildConditionResult('aidedToTarget', input.measurements, input.preview),
    actualAided: buildConditionResult('actualAided', input.measurements, input.preview),
  } satisfies Record<ArrowSpeechIndexConditionKey, ArrowSpeechIndexConditionResult>

  return {
    ...input.preview,
    conditions,
  }
}

/** Prototype demo fixture for tests — moderate sloping SNHL with underfit aided response. */
export function prototypeAsiMeasurements(): AsiExtractedMeasurements {
  const leftAudiogram: Partial<Record<SiiOctaveFrequency, number>> = {
    250: 25,
    500: 30,
    1000: 40,
    2000: 50,
    4000: 60,
    8000: 65,
  }
  const rightAudiogram: Partial<Record<SiiOctaveFrequency, number>> = {
    250: 30,
    500: 35,
    1000: 45,
    2000: 55,
    4000: 65,
    8000: 70,
  }
  const leftTarget: Partial<Record<SiiOctaveFrequency, number>> = {
    250: 1.5,
    500: 1.5,
    1000: 15.6,
    2000: 35.6,
    4000: 41.4,
    8000: 32,
  }
  const rightTarget: Partial<Record<SiiOctaveFrequency, number>> = {
    250: 0.4,
    500: 0.4,
    1000: 13.9,
    2000: 34.8,
    4000: 40.9,
    8000: 32,
  }
  const leftActual: Partial<Record<SiiOctaveFrequency, number>> = {
    250: 0.1,
    500: 0.1,
    1000: 6.6,
    2000: 10.5,
    4000: -3.1,
    8000: 14,
  }
  const rightActual: Partial<Record<SiiOctaveFrequency, number>> = {
    250: 0.8,
    500: 0.8,
    1000: 6.2,
    2000: 12,
    4000: 1.3,
    8000: 15,
  }

  return {
    audiogram: { left: leftAudiogram, right: rightAudiogram },
    targetRem: { left: leftTarget, right: rightTarget },
    actualRem: { left: leftActual, right: rightActual },
    signalLevelDbSpl: ASI_INPUT_LEVEL_DB_SPL,
  }
}

export { hasAudiogramEar, hasRemEar }
