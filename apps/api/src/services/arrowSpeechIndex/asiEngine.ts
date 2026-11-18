import type {
  ArrowSpeechIndexAudiogramLevelSources,
  ArrowSpeechIndexBandAudibility,
  ArrowSpeechIndexBandPlotCoordinates,
  ArrowSpeechIndexBandSource,
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexConditionKey,
  ArrowSpeechIndexConditionPlotCoordinates,
  ArrowSpeechIndexConditionResult,
  ArrowSpeechIndexConditionThresholdPoint,
  ArrowSpeechIndexConditionThresholdsHl,
  ArrowSpeechIndexEarScore,
  ArrowSpeechIndexIssue,
  ArrowSpeechIndexPlotDot,
  ArrowSpeechIndexPlotThresholdPoint,
  ArrowSpeechIndexPreviewResponse,
} from '@quiver/types'

import {
  ASI_CONDITION_LABELS,
  SII_OCTAVE_BAND_TABLE,
  SII_OCTAVE_FREQUENCIES,
  type AsiConditionKey,
  type SiiOctaveFrequency,
} from './asiConfig'
import { applyArrowImportanceOverlay } from './asiArrowWeighting'
import {
  internalNoiseByFrequency,
  speechSplByFrequency,
  importanceByFrequency,
} from './asiBandConfig'
import { SII_THIRD_OCTAVE_BAND_TABLE, SII_THIRD_OCTAVE_FREQUENCIES } from './asiThirdOctaveConfig'
import {
  buildAllBandInputsFromSourcedThresholds,
  computeBinauralSiiGlimpsing,
  computeBinauralSiiGlimpsingRenormalized,
  computeMonauralSiiRenormalized,
  computePrimaryMonauralSii,
  computeStrictMonauralSii,
  isBandCoveredForAided,
  isBandCoveredForUnaided,
  siiToPercent,
  totalEffectiveImportance,
  binauralTotalEffectiveImportance,
  type GenericSiiBandResult,
  type SiiBandInput,
  type SiiBandResult,
} from './siiEngine'
import { extractAsiMeasurements } from './asiMeasureExtract'
import { resolveLevelAtFrequency, type FreqLevelPoint } from './asiInterpolation'

export type AsiOctaveSourcedLevel = {
  valueDb: number
  source: ArrowSpeechIndexBandSource
}

export type AsiEarSourcedFreqValues = {
  left: Partial<Record<number, AsiOctaveSourcedLevel>>
  right: Partial<Record<number, AsiOctaveSourcedLevel>>
}

export type AsiExtractedMeasurements = {
  audiogramPrimary: AsiEarSourcedFreqValues
  audiogramStrict: AsiEarSourcedFreqValues
  targetRemPrimary: AsiEarSourcedFreqValues
  targetRemStrict: AsiEarSourcedFreqValues
  actualRemPrimary: AsiEarSourcedFreqValues
  actualRemStrict: AsiEarSourcedFreqValues
  signalLevelDbSpl: number
  audiogramLevelSources?: ArrowSpeechIndexAudiogramLevelSources
}

export type AsiEngineInput = {
  measurements: AsiExtractedMeasurements
  preview: ArrowSpeechIndexPreviewResponse
}

type EarComputeResult = {
  bands: GenericSiiBandResult[]
  strictBands: SiiBandResult[] | null
  asiPercent: number | null
  strictSiiPercent: number | null
  coverage: number
  thresholdSources: Partial<Record<number, ArrowSpeechIndexBandSource>>
  gainSources: Partial<Record<number, ArrowSpeechIndexBandSource>>
}

const AUDIOGRAM_DB_HL_MIN = -10
const AUDIOGRAM_DB_HL_MAX = 120
const SPEECH_BAND_HALF_RANGE_DB = 15
const DEFAULT_PLOT_DOT_COUNT = 100

function isOffAudiogramScale(levelDbHl: number): boolean {
  return levelDbHl < AUDIOGRAM_DB_HL_MIN || levelDbHl > AUDIOGRAM_DB_HL_MAX
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100
}

function hasAudiogramEar(values: AsiEarSourcedFreqValues, ear: 'left' | 'right'): boolean {
  return Object.keys(values[ear]).length > 0
}

function hasRemEar(values: AsiEarSourcedFreqValues, ear: 'left' | 'right'): boolean {
  return Object.keys(values[ear]).length > 0
}

/** Public band plus the engine disturbance, used only while placing the overlay. */
type PlotSourceBand = ArrowSpeechIndexBandAudibility & {
  equivalentDisturbanceDb?: number | null
}

function toEarScore(
  result: EarComputeResult | null,
  mode: 'unaided' | 'aided',
): Omit<ArrowSpeechIndexEarScore, 'bands'> & { bands: PlotSourceBand[] } {
  const speechByFreq = speechSplByFrequency(SII_THIRD_OCTAVE_BAND_TABLE)
  const importanceByFreq = importanceByFrequency(SII_THIRD_OCTAVE_BAND_TABLE)

  if (result == null || result.bands.length === 0) {
    return {
      percent: null,
      strictSiiPercent: null,
      coverage: 0,
      bands: SII_THIRD_OCTAVE_FREQUENCIES.map((frequencyHz) => ({
        frequencyHz,
        audibility: null,
        source: 'missing' as const,
        thresholdSplDb: null,
        speechSplDb: speechByFreq.get(frequencyHz) ?? null,
        importance: importanceByFreq.get(frequencyHz) ?? null,
        equivalentDisturbanceDb: null,
      })),
    }
  }

  return {
    percent: result.asiPercent,
    strictSiiPercent: result.strictSiiPercent,
    coverage: result.coverage,
    bands: SII_THIRD_OCTAVE_FREQUENCIES.map((frequencyHz): PlotSourceBand => {
      const band = result.bands.find((b) => b.frequencyHz === frequencyHz)
      const thSource = result.thresholdSources[frequencyHz] ?? 'missing'
      const gSource = result.gainSources[frequencyHz] ?? 'missing'
      const isCovered =
        mode === 'aided'
          ? isBandCoveredForAided(thSource, gSource)
          : isBandCoveredForUnaided(thSource)

      if (band == null || !isCovered) {
        return {
          frequencyHz,
          audibility: null,
          source: 'missing',
          thresholdSplDb: null,
          speechSplDb:
            band != null
              ? Math.round(band.speechSplDb * 10) / 10
              : (speechByFreq.get(frequencyHz) ?? null),
          importance:
            band != null
              ? Math.round(band.effectiveImportance * 10000) / 10000
              : (importanceByFreq.get(frequencyHz) ?? null),
          equivalentDisturbanceDb: null,
        }
      }

      const resolvedSource: ArrowSpeechIndexBandSource =
        mode === 'aided'
          ? thSource === 'measured' && gSource === 'measured'
            ? 'measured'
            : 'interpolated'
          : thSource

      return {
        frequencyHz,
        audibility: Math.round(band.audibility * 1000) / 1000,
        source: resolvedSource,
        thresholdSplDb: Math.round(band.thresholdSplDb * 10) / 10,
        speechSplDb: Math.round(band.speechSplDb * 10) / 10,
        importance: Math.round(band.effectiveImportance * 10000) / 10000,
        equivalentDisturbanceDb: band.equivalentDisturbanceDb,
      }
    }),
  }
}

function toPublicEarScore(
  score: Omit<ArrowSpeechIndexEarScore, 'bands'> & { bands: readonly PlotSourceBand[] },
): ArrowSpeechIndexEarScore {
  return {
    percent: score.percent,
    strictSiiPercent: score.strictSiiPercent,
    coverage: score.coverage,
    bands: score.bands.map((band) => ({
      frequencyHz: band.frequencyHz,
      audibility: band.audibility,
      source: band.source,
      thresholdSplDb: band.thresholdSplDb,
      speechSplDb: band.speechSplDb,
      importance: band.importance,
    })),
  }
}

function isEligiblePlotBand(band: PlotSourceBand | undefined): band is PlotSourceBand & {
  audibility: number
  importance: number
  speechSplDb: number
} {
  return (
    band != null &&
    band.source !== 'missing' &&
    band.importance != null &&
    band.importance > 0 &&
    band.audibility != null &&
    band.speechSplDb != null
  )
}

function pickBetterEarPlotBand(
  left: PlotSourceBand | undefined,
  right: PlotSourceBand | undefined,
):
  | (PlotSourceBand & {
      audibility: number
      importance: number
      speechSplDb: number
    })
  | null {
  const leftOk = isEligiblePlotBand(left)
  const rightOk = isEligiblePlotBand(right)
  if (leftOk && rightOk) {
    if (right.audibility > left.audibility) return right
    if (left.audibility > right.audibility) return left
    const leftTh = left.thresholdSplDb ?? Infinity
    const rightTh = right.thresholdSplDb ?? Infinity
    return rightTh < leftTh ? right : left
  }
  if (leftOk) return left
  if (rightOk) return right
  return null
}

/**
 * Computes per-band and flattened count-the-dots speech overlay coordinates in dB HL.
 * Each dot is (E ± the band half-range) − X. The dashed curve is D − X.
 * X is the internal-noise spectrum, the same X the score adds the hearing level to.
 */
export function buildConditionPlotCoordinatesFromBands(params: {
  leftBands: readonly PlotSourceBand[]
  rightBands: readonly PlotSourceBand[]
  internalNoiseByFreq: ReadonlyMap<number, number>
  totalDots?: number
}): ArrowSpeechIndexConditionPlotCoordinates {
  const { leftBands, rightBands, internalNoiseByFreq, totalDots = DEFAULT_PLOT_DOT_COUNT } = params
  const leftByFreq = new Map(leftBands.map((b) => [b.frequencyHz, b]))
  const rightByFreq = new Map(rightBands.map((b) => [b.frequencyHz, b]))
  const orderedFreqs = [...new Set([...leftByFreq.keys(), ...rightByFreq.keys()])].sort(
    (a, b) => a - b,
  )

  const betterByFreq = new Map<
    number,
    PlotSourceBand & { audibility: number; importance: number; speechSplDb: number }
  >()
  for (const freq of orderedFreqs) {
    const picked = pickBetterEarPlotBand(leftByFreq.get(freq), rightByFreq.get(freq))
    if (picked != null) {
      betterByFreq.set(freq, picked)
    }
  }

  const eligible = [...betterByFreq.values()]
  const importanceSum = eligible.reduce((sum, b) => sum + b.importance, 0)
  if (eligible.length === 0 || importanceSum <= 0) {
    return {
      bands: orderedFreqs.map((bandFrequencyHz) => ({
        bandFrequencyHz,
        thresholdPoint: null,
        dots: [],
      })),
      dots: [],
      thresholdCurve: [],
    }
  }

  const bandDotsByFreq = new Map<number, ArrowSpeechIndexPlotDot[]>()
  const thresholdByFreq = new Map<number, ArrowSpeechIndexPlotThresholdPoint>()
  const allDots: ArrowSpeechIndexPlotDot[] = []
  const thresholdCurve: ArrowSpeechIndexPlotThresholdPoint[] = []
  let assigned = 0

  for (let i = 0; i < eligible.length; i++) {
    const band = eligible[i]!
    const internalNoiseDb = internalNoiseByFreq.get(band.frequencyHz) ?? 0
    // Clamped audibility cannot recover a disturbance above the speech range.
    // The engine disturbance keeps the curve on the hearing threshold when masking is not limiting.
    const disturbanceSpl =
      band.equivalentDisturbanceDb != null && Number.isFinite(band.equivalentDisturbanceDb)
        ? band.equivalentDisturbanceDb
        : band.speechSplDb +
          SPEECH_BAND_HALF_RANGE_DB -
          2 * SPEECH_BAND_HALF_RANGE_DB * clamp01(band.audibility)
    const thresholdLevelDbHl = roundTwoDecimals(disturbanceSpl - internalNoiseDb)
    const thresholdPoint: ArrowSpeechIndexPlotThresholdPoint = {
      frequencyHz: band.frequencyHz,
      levelDbHl: thresholdLevelDbHl,
      offScale: isOffAudiogramScale(thresholdLevelDbHl),
    }
    thresholdByFreq.set(band.frequencyHz, thresholdPoint)
    thresholdCurve.push(thresholdPoint)

    const isLast = i === eligible.length - 1
    const bandDotCount = isLast
      ? totalDots - assigned
      : Math.round((totalDots * band.importance) / importanceSum)
    assigned += bandDotCount

    const bandDots: ArrowSpeechIndexPlotDot[] = []
    if (bandDotCount > 0) {
      const lowSpl = band.speechSplDb - SPEECH_BAND_HALF_RANGE_DB
      const highSpl = band.speechSplDb + SPEECH_BAND_HALF_RANGE_DB
      const logCenter = Math.log10(band.frequencyHz)

      for (let d = 0; d < bandDotCount; d++) {
        const t = bandDotCount <= 1 ? 0.5 : d / (bandDotCount - 1)
        const levelSpl = lowSpl + t * (highSpl - lowSpl)
        const levelDbHl = roundTwoDecimals(levelSpl - internalNoiseDb)
        const jitter = ((d % 3) - 1) * 0.006
        const dot: ArrowSpeechIndexPlotDot = {
          frequencyHz: roundTwoDecimals(10 ** (logCenter + jitter)),
          levelDbHl,
          audible: levelSpl >= disturbanceSpl,
          offScale: isOffAudiogramScale(levelDbHl),
        }
        bandDots.push(dot)
        allDots.push(dot)
      }
    }
    bandDotsByFreq.set(band.frequencyHz, bandDots)
  }

  const bands: ArrowSpeechIndexBandPlotCoordinates[] = orderedFreqs.map((bandFrequencyHz) => ({
    bandFrequencyHz,
    thresholdPoint: thresholdByFreq.get(bandFrequencyHz) ?? null,
    dots: bandDotsByFreq.get(bandFrequencyHz) ?? [],
  }))

  return {
    bands,
    dots: allDots,
    thresholdCurve,
  }
}

function buildConditionThresholdsHlForEar(params: {
  audiogramPrimary: AsiEarSourcedFreqValues
  insertionGainPrimary: AsiEarSourcedFreqValues | undefined
  ear: 'left' | 'right'
  mode: 'unaided' | 'aided'
}): ArrowSpeechIndexConditionThresholdPoint[] {
  const { audiogramPrimary, insertionGainPrimary, ear, mode } = params
  const points: ArrowSpeechIndexConditionThresholdPoint[] = []

  for (const freq of SII_THIRD_OCTAVE_FREQUENCIES) {
    const th = audiogramPrimary[ear][freq]
    if (th == null || !isBandCoveredForUnaided(th.source)) continue

    if (mode === 'unaided') {
      points.push({
        frequencyHz: freq,
        levelDbHl: Math.round(th.valueDb * 10) / 10,
        source: th.source === 'measured' ? 'measured' : 'interpolated',
      })
      continue
    }

    const g = insertionGainPrimary?.[ear][freq]
    if (g == null || !isBandCoveredForAided(th.source, g.source)) continue
    points.push({
      frequencyHz: freq,
      levelDbHl: Math.round((th.valueDb - g.valueDb) * 10) / 10,
      source: th.source === 'measured' && g.source === 'measured' ? 'measured' : 'interpolated',
    })
  }

  return points
}

function buildConditionThresholdsHl(params: {
  audiogramPrimary: AsiEarSourcedFreqValues
  insertionGainPrimary: AsiEarSourcedFreqValues | undefined
  mode: 'unaided' | 'aided'
}): ArrowSpeechIndexConditionThresholdsHl {
  return {
    left: buildConditionThresholdsHlForEar({ ...params, ear: 'left' }),
    right: buildConditionThresholdsHlForEar({ ...params, ear: 'right' }),
  }
}

function buildStrictBandInputs(
  thresholdByFreq: Partial<Record<SiiOctaveFrequency, AsiOctaveSourcedLevel>>,
  gainByFreq: Partial<Record<SiiOctaveFrequency, AsiOctaveSourcedLevel>>,
  mode: 'unaided' | 'aided',
): {
  inputs: SiiBandInput[]
  thresholdSources: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>>
  gainSources: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>>
} | null {
  const inputs: SiiBandInput[] = []
  const thresholdSources: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>> = {}
  const gainSources: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>> = {}

  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const th = thresholdByFreq[freq]
    if (th == null) return null
    thresholdSources[freq] = th.source

    let gain = 0
    if (mode === 'aided') {
      const g = gainByFreq[freq]
      if (g == null) return null
      gainSources[freq] = g.source
      gain = g.valueDb
    }

    inputs.push({
      frequencyHz: freq,
      thresholdSplDb: th.valueDb - gain,
    })
  }

  return { inputs, thresholdSources, gainSources }
}

function computeEarSii(
  audiogramPrimary: AsiEarSourcedFreqValues,
  audiogramStrict: AsiEarSourcedFreqValues,
  ear: 'left' | 'right',
  insertionGainPrimary: AsiEarSourcedFreqValues | undefined,
  insertionGainStrict: AsiEarSourcedFreqValues | undefined,
  mode: 'unaided' | 'aided',
): EarComputeResult | null {
  if (!hasAudiogramEar(audiogramPrimary, ear)) return null

  const thresholdPrimary: Partial<Record<number, AsiOctaveSourcedLevel>> = {}
  for (const freq of SII_THIRD_OCTAVE_FREQUENCIES) {
    const val = audiogramPrimary[ear][freq]
    if (val != null) thresholdPrimary[freq] = val
  }

  const gainPrimary: Partial<Record<number, AsiOctaveSourcedLevel>> = {}
  if (insertionGainPrimary != null) {
    for (const freq of SII_THIRD_OCTAVE_FREQUENCIES) {
      const val = insertionGainPrimary[ear][freq]
      if (val != null) gainPrimary[freq] = val
    }
  }

  const { inputs, thresholdSources, gainSources } = buildAllBandInputsFromSourcedThresholds({
    frequencies: SII_THIRD_OCTAVE_FREQUENCIES,
    thresholdByFreq: thresholdPrimary,
    insertionGainByFreq: mode === 'aided' ? gainPrimary : undefined,
  })

  if (inputs.length === 0) return null

  const primaryRaw = computePrimaryMonauralSii(inputs, thresholdSources).bands
  const primaryBands = applyArrowImportanceOverlay(primaryRaw)

  const isCovered =
    mode === 'aided'
      ? (band: GenericSiiBandResult) => {
          const thSource = thresholdSources[band.frequencyHz] ?? 'missing'
          const gSource = gainSources[band.frequencyHz] ?? 'missing'
          return isBandCoveredForAided(thSource, gSource)
        }
      : (band: GenericSiiBandResult) =>
          isBandCoveredForUnaided(thresholdSources[band.frequencyHz] ?? 'missing')

  const renormalized = computeMonauralSiiRenormalized(
    primaryBands,
    isCovered,
    totalEffectiveImportance(primaryBands),
  )

  const thresholdStrict: Partial<Record<SiiOctaveFrequency, AsiOctaveSourcedLevel>> = {}
  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const val = audiogramStrict[ear][freq]
    if (val != null) thresholdStrict[freq] = val
  }

  const gainStrict: Partial<Record<SiiOctaveFrequency, AsiOctaveSourcedLevel>> = {}
  if (insertionGainStrict != null) {
    for (const freq of SII_OCTAVE_FREQUENCIES) {
      const val = insertionGainStrict[ear][freq]
      if (val != null) gainStrict[freq] = val
    }
  }

  const strictBuilt = buildStrictBandInputs(thresholdStrict, gainStrict, mode)
  const strictResult =
    strictBuilt != null
      ? computeStrictMonauralSii(
          strictBuilt.inputs,
          strictBuilt.thresholdSources,
          mode === 'aided' ? strictBuilt.gainSources : undefined,
        )
      : null

  return {
    bands: renormalized.bands,
    strictBands: strictResult?.bands ?? null,
    asiPercent: renormalized.coverage > 0 ? renormalized.renormalizedSiiPercent : null,
    strictSiiPercent: strictResult?.siiPercent ?? null,
    coverage: renormalized.coverage,
    thresholdSources,
    gainSources,
  }
}

type BinauralScores = {
  percent: number | null
  strictSiiPercent: number | null
  coverage: number
}

function computeBinauralScores(
  left: EarComputeResult | null,
  right: EarComputeResult | null,
  mode: 'unaided' | 'aided',
): BinauralScores {
  if (left != null && right != null) {
    const isCovered = (
      freq: number,
      leftBand: GenericSiiBandResult | undefined,
      rightBand: GenericSiiBandResult | undefined,
    ): boolean => {
      if (mode === 'aided') {
        const leftOk =
          leftBand != null &&
          isBandCoveredForAided(
            left.thresholdSources[freq] ?? 'missing',
            left.gainSources[freq] ?? 'missing',
          )
        const rightOk =
          rightBand != null &&
          isBandCoveredForAided(
            right.thresholdSources[freq] ?? 'missing',
            right.gainSources[freq] ?? 'missing',
          )
        return leftOk || rightOk
      }
      const leftOk =
        leftBand != null && isBandCoveredForUnaided(left.thresholdSources[freq] ?? 'missing')
      const rightOk =
        rightBand != null && isBandCoveredForUnaided(right.thresholdSources[freq] ?? 'missing')
      return leftOk || rightOk
    }

    const totalImportance = binauralTotalEffectiveImportance(
      left.bands,
      right.bands,
      SII_THIRD_OCTAVE_BAND_TABLE,
    )
    const renormalized = computeBinauralSiiGlimpsingRenormalized(
      left.bands,
      right.bands,
      SII_THIRD_OCTAVE_BAND_TABLE,
      isCovered,
      totalImportance,
    )
    const strictSii =
      left.strictBands != null && right.strictBands != null
        ? computeBinauralSiiGlimpsing(left.strictBands, right.strictBands, SII_OCTAVE_BAND_TABLE)
        : null

    return {
      percent: renormalized.coverage > 0 ? renormalized.renormalizedSiiPercent : null,
      strictSiiPercent: strictSii != null ? siiToPercent(strictSii) : null,
      coverage: renormalized.coverage,
    }
  }

  const single = left ?? right
  if (single == null) {
    return { percent: null, strictSiiPercent: null, coverage: 0 }
  }

  return {
    percent: single.asiPercent,
    strictSiiPercent: single.strictSiiPercent,
    coverage: single.coverage,
  }
}

function buildConditionResult(
  key: AsiConditionKey,
  measurements: AsiExtractedMeasurements,
  preview: ArrowSpeechIndexPreviewResponse,
): ArrowSpeechIndexConditionResult {
  const issueForCondition = preview.issues.find(
    (i: ArrowSpeechIndexIssue) => i.condition === key && i.severity === 'error',
  )

  const mode = key === 'unaided' ? 'unaided' : 'aided'
  const insertionGainPrimary =
    key === 'aidedToTarget'
      ? measurements.targetRemPrimary
      : key === 'actualAided'
        ? measurements.actualRemPrimary
        : undefined
  const insertionGainStrict =
    key === 'aidedToTarget'
      ? measurements.targetRemStrict
      : key === 'actualAided'
        ? measurements.actualRemStrict
        : undefined

  const leftResult =
    key === 'unaided'
      ? computeEarSii(
          measurements.audiogramPrimary,
          measurements.audiogramStrict,
          'left',
          undefined,
          undefined,
          'unaided',
        )
      : computeEarSii(
          measurements.audiogramPrimary,
          measurements.audiogramStrict,
          'left',
          insertionGainPrimary,
          insertionGainStrict,
          'aided',
        )
  const rightResult =
    key === 'unaided'
      ? computeEarSii(
          measurements.audiogramPrimary,
          measurements.audiogramStrict,
          'right',
          undefined,
          undefined,
          'unaided',
        )
      : computeEarSii(
          measurements.audiogramPrimary,
          measurements.audiogramStrict,
          'right',
          insertionGainPrimary,
          insertionGainStrict,
          'aided',
        )

  const binaural = computeBinauralScores(leftResult, rightResult, mode)
  const hasLeft = leftResult != null
  const hasRight = rightResult != null
  const available = (hasLeft || hasRight) && (mode === 'unaided' || binaural.coverage > 0)

  let dataNeededReason: string | null = null
  if (!available) {
    dataNeededReason =
      issueForCondition?.message ?? 'Required data is not available for this condition.'
  }

  const leftScore = toEarScore(leftResult, mode)
  const rightScore = toEarScore(rightResult, mode)
  const plotCoordinates = buildConditionPlotCoordinatesFromBands({
    leftBands: leftScore.bands,
    rightBands: rightScore.bands,
    internalNoiseByFreq: internalNoiseByFrequency(SII_THIRD_OCTAVE_BAND_TABLE),
  })
  const conditionThresholdsHl = buildConditionThresholdsHl({
    audiogramPrimary: measurements.audiogramPrimary,
    insertionGainPrimary,
    mode,
  })

  return {
    key,
    label: ASI_CONDITION_LABELS[key],
    available,
    dataNeededReason,
    perEar: {
      left: toPublicEarScore(leftScore),
      right: toPublicEarScore(rightScore),
    },
    binaural,
    conditionThresholdsHl,
    plotCoordinates,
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
function sourced(
  valueDb: number,
  source: ArrowSpeechIndexBandSource = 'measured',
): AsiOctaveSourcedLevel {
  return { valueDb, source }
}

function expandOctaveEarToFrequencies(
  octaveEar: Partial<Record<number, AsiOctaveSourcedLevel>>,
  frequencies: readonly number[],
): Partial<Record<number, AsiOctaveSourcedLevel>> {
  const points: FreqLevelPoint[] = Object.entries(octaveEar).map(([freq, level]) => ({
    frequencyHz: Number(freq),
    levelDb: level!.valueDb,
  }))
  const out: Partial<Record<number, AsiOctaveSourcedLevel>> = {}
  for (const freq of frequencies) {
    const resolved = resolveLevelAtFrequency(points, freq)
    if (resolved.valueDb != null) {
      out[freq] = { valueDb: resolved.valueDb, source: resolved.source }
    }
  }
  return out
}

function buildRemEarMaps(
  leftOctave: Partial<Record<SiiOctaveFrequency, number>>,
  rightOctave: Partial<Record<SiiOctaveFrequency, number>>,
  frequencies: readonly number[],
): AsiEarSourcedFreqValues {
  const left = Object.fromEntries(
    Object.entries(leftOctave).map(([freq, val]) => [Number(freq), sourced(val)]),
  )
  const right = Object.fromEntries(
    Object.entries(rightOctave).map(([freq, val]) => [Number(freq), sourced(val)]),
  )
  return {
    left: expandOctaveEarToFrequencies(left, frequencies),
    right: expandOctaveEarToFrequencies(right, frequencies),
  }
}

export function prototypeAsiMeasurements(): AsiExtractedMeasurements {
  const extracted = extractAsiMeasurements(
    {
      noahStandardVersion: '501',
      ears: [
        {
          earSide: 'left',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 250, levelDb: 25, status: 'normal', masked: false },
            { frequencyHz: 500, levelDb: 30, status: 'normal', masked: false },
            { frequencyHz: 1000, levelDb: 40, status: 'normal', masked: false },
            { frequencyHz: 2000, levelDb: 50, status: 'normal', masked: false },
            { frequencyHz: 4000, levelDb: 60, status: 'normal', masked: false },
            { frequencyHz: 8000, levelDb: 65, status: 'normal', masked: false },
          ],
        },
        {
          earSide: 'right',
          stimulusOutput: 'AC',
          tonePoints: [
            { frequencyHz: 250, levelDb: 30, status: 'normal', masked: false },
            { frequencyHz: 500, levelDb: 35, status: 'normal', masked: false },
            { frequencyHz: 1000, levelDb: 45, status: 'normal', masked: false },
            { frequencyHz: 2000, levelDb: 55, status: 'normal', masked: false },
            { frequencyHz: 4000, levelDb: 65, status: 'normal', masked: false },
            { frequencyHz: 8000, levelDb: 70, status: 'normal', masked: false },
          ],
        },
      ],
    },
    [],
  )

  const targetRemStrict = buildRemEarMaps(
    { 250: 1.5, 500: 1.5, 1000: 15.6, 2000: 35.6, 4000: 41.4, 8000: 32 },
    { 250: 0.4, 500: 0.4, 1000: 13.9, 2000: 34.8, 4000: 40.9, 8000: 32 },
    SII_OCTAVE_FREQUENCIES,
  )
  const actualRemStrict = buildRemEarMaps(
    { 250: 0.1, 500: 0.1, 1000: 6.6, 2000: 10.5, 4000: -3.1, 8000: 14 },
    { 250: 0.8, 500: 0.8, 1000: 6.2, 2000: 12, 4000: 1.3, 8000: 15 },
    SII_OCTAVE_FREQUENCIES,
  )

  return {
    ...extracted,
    targetRemPrimary: buildRemEarMaps(
      { 250: 1.5, 500: 1.5, 1000: 15.6, 2000: 35.6, 4000: 41.4, 8000: 32 },
      { 250: 0.4, 500: 0.4, 1000: 13.9, 2000: 34.8, 4000: 40.9, 8000: 32 },
      SII_THIRD_OCTAVE_FREQUENCIES,
    ),
    targetRemStrict,
    actualRemPrimary: buildRemEarMaps(
      { 250: 0.1, 500: 0.1, 1000: 6.6, 2000: 10.5, 4000: -3.1, 8000: 14 },
      { 250: 0.8, 500: 0.8, 1000: 6.2, 2000: 12, 4000: 1.3, 8000: 15 },
      SII_THIRD_OCTAVE_FREQUENCIES,
    ),
    actualRemStrict,
  }
}

export { hasAudiogramEar, hasRemEar }
