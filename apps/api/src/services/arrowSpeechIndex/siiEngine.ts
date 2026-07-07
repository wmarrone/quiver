import type { ArrowSpeechIndexBandSource } from '@quiver/types'

import {
  SII_DEFAULT_NOISE_DB_SPL,
  SII_OCTAVE_BAND_IMPORTANCE,
  SII_OCTAVE_BAND_TABLE,
  SII_OCTAVE_FREQUENCIES,
  enforceRangeZeroOne,
  hlToEquivalentThresholdSpl,
  type SiiOctaveFrequency,
} from './asiConfig'
import {
  hlToEquivalentThresholdSplForBand,
  type GenericSiiBandInput,
  type GenericSiiBandResult,
  type SiiBandTable,
} from './asiBandConfig'
import { SII_THIRD_OCTAVE_BAND_TABLE } from './asiThirdOctaveConfig'

export type { GenericSiiBandInput, GenericSiiBandResult } from './asiBandConfig'

export type SiiBandInput = GenericSiiBandInput & { frequencyHz: SiiOctaveFrequency }
export type SiiBandResult = GenericSiiBandResult & { frequencyHz: SiiOctaveFrequency }

export type SiiMonauralResult = {
  sii: number
  siiPercent: number
  bands: SiiBandResult[]
}

export type GenericSiiMonauralResult = {
  sii: number
  siiPercent: number
  bands: GenericSiiBandResult[]
}

export type SiiRenormalizedResult = {
  rawSii: number
  renormalizedSii: number
  renormalizedSiiPercent: number
  coverage: number
  bands: GenericSiiBandResult[]
}

/** ANSI S3.5 §4.3.2 — self-speech masking V_i = E'_i - 24 dB. */
function computeSelfSpeechMaskingSpectrum(speechSplDb: number[]): number[] {
  return speechSplDb.map((level) => level - 24)
}

/**
 * ANSI S3.5 §4.3.2.3–4.3.2.5 — upward spread of masking and equivalent masking Z_i.
 * Reference: Google speech_intelligibility_index / Loizou MATLAB implementation.
 */
function computeEquivalentMaskingSpectrum(
  noiseSplDb: number[],
  selfSpeechMasking: number[],
  centerFrequenciesHz: readonly number[],
): number[] {
  const n = noiseSplDb.length
  const b = selfSpeechMasking.map((v, i) => Math.max(v, noiseSplDb[i]!))
  const c = b.map(
    (level, i) => 0.6 * (level + 10 * Math.log10(centerFrequenciesHz[i]!) - 6.353) - 80,
  )

  const z: number[] = []
  z[0] = b[0]!
  for (let i = 1; i < n; i++) {
    let spreadSum = 0
    for (let k = 0; k < i; k++) {
      spreadSum +=
        10 **
        (0.1 *
          (b[k]! +
            3.32 * c[k]! * Math.log10((0.89 * centerFrequenciesHz[i]!) / centerFrequenciesHz[k]!)))
    }
    z[i] = 10 * Math.log10(10 ** (0.1 * noiseSplDb[i]!) + spreadSum)
  }
  return z
}

function computeBandFromTable(params: {
  table: SiiBandTable
  index: number
  input: GenericSiiBandInput
  importanceMultiplier?: number
  thresholdSource: ArrowSpeechIndexBandSource
  speechSplDb: number[]
  noiseSplDb: number[]
  maskingSpectrum?: number[]
}): GenericSiiBandResult {
  const {
    table,
    index,
    input,
    importanceMultiplier = 1,
    thresholdSource,
    speechSplDb,
    noiseSplDb,
    maskingSpectrum,
  } = params
  const freq = input.frequencyHz
  const speechSpl = input.speechSplDb ?? speechSplDb[index]!
  const noiseSpl = input.noiseSplDb ?? noiseSplDb[index]!
  const thresholdSplDb = input.thresholdSplDb
  const conductiveLossDb = input.conductiveLossDb ?? 0
  const internalNoiseSpl = table.internalNoiseSpl[index]!
  const referenceSpeechUi = table.speechNormalSpl[index]!

  const internalNoiseEquivalentDb = internalNoiseSpl + thresholdSplDb
  const equivalentDisturbanceDb =
    table.procedure === 'octave-shortcut'
      ? Math.max(noiseSpl, internalNoiseEquivalentDb)
      : Math.max(maskingSpectrum?.[index] ?? noiseSpl, internalNoiseEquivalentDb)

  const levelDistortion = enforceRangeZeroOne(
    1 - (speechSpl - referenceSpeechUi - 10 - conductiveLossDb) / 160,
  )
  const audibilityFactor = enforceRangeZeroOne((speechSpl - equivalentDisturbanceDb + 15) / 30)
  const audibility = levelDistortion * audibilityFactor
  const importance = table.importance[index]!
  const effectiveImportance = importance * importanceMultiplier
  const weightedAudibility = effectiveImportance * audibility

  return {
    frequencyHz: freq,
    speechSplDb: speechSpl,
    noiseSplDb: noiseSpl,
    thresholdSplDb,
    equivalentDisturbanceDb,
    levelDistortion,
    audibilityFactor,
    audibility,
    importance,
    effectiveImportance,
    weightedAudibility,
    thresholdSource,
  }
}

export function computeMonauralSiiFromBandTable(params: {
  table: SiiBandTable
  bandInputs: GenericSiiBandInput[]
  thresholdSources?: Partial<Record<number, ArrowSpeechIndexBandSource>>
  importanceMultipliers?: Partial<Record<number, number>>
}): GenericSiiMonauralResult {
  const { table, bandInputs, thresholdSources, importanceMultipliers } = params
  const speechSplDb = table.frequenciesHz.map((freq, index) => {
    const input = bandInputs.find((b) => b.frequencyHz === freq)
    return input?.speechSplDb ?? table.speechNormalSpl[index]!
  })
  const noiseSplDb = table.frequenciesHz.map((freq) => {
    const input = bandInputs.find((b) => b.frequencyHz === freq)
    return input?.noiseSplDb ?? SII_DEFAULT_NOISE_DB_SPL
  })

  const selfSpeechMasking =
    table.procedure === 'one-third-octave-full' ? computeSelfSpeechMaskingSpectrum(speechSplDb) : []
  const maskingSpectrum =
    table.procedure === 'one-third-octave-full'
      ? computeEquivalentMaskingSpectrum(noiseSplDb, selfSpeechMasking, table.frequenciesHz)
      : undefined

  const bands: GenericSiiBandResult[] = []
  for (const input of bandInputs) {
    const index = table.frequenciesHz.indexOf(input.frequencyHz)
    if (index < 0) continue
    bands.push(
      computeBandFromTable({
        table,
        index,
        input,
        importanceMultiplier: importanceMultipliers?.[input.frequencyHz] ?? 1,
        thresholdSource: thresholdSources?.[input.frequencyHz] ?? 'measured',
        speechSplDb,
        noiseSplDb,
        maskingSpectrum,
      }),
    )
  }

  const sii = bands.reduce((sum, band) => sum + band.weightedAudibility, 0)
  return { sii, siiPercent: siiToPercent(sii), bands }
}

/**
 * Compute monaural ANSI S3.5-2007 SII using the octave-band procedure.
 */
export function computeMonauralSii(
  bandInputs: SiiBandInput[],
  thresholdSources?: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>>,
): SiiMonauralResult {
  const result = computeMonauralSiiFromBandTable({
    table: SII_OCTAVE_BAND_TABLE,
    bandInputs,
    thresholdSources,
  })
  return {
    sii: result.sii,
    siiPercent: result.siiPercent,
    bands: result.bands as SiiBandResult[],
  }
}

export function computePrimaryMonauralSii(
  bandInputs: GenericSiiBandInput[],
  thresholdSources?: Partial<Record<number, ArrowSpeechIndexBandSource>>,
  importanceMultipliers?: Partial<Record<number, number>>,
): GenericSiiMonauralResult {
  return computeMonauralSiiFromBandTable({
    table: SII_THIRD_OCTAVE_BAND_TABLE,
    bandInputs,
    thresholdSources,
    importanceMultipliers,
  })
}

export function isBandCoveredForUnaided(source: ArrowSpeechIndexBandSource): boolean {
  return source === 'measured' || source === 'interpolated'
}

export function isBandCoveredForAided(
  thresholdSource: ArrowSpeechIndexBandSource,
  gainSource: ArrowSpeechIndexBandSource,
): boolean {
  return isBandCoveredForUnaided(thresholdSource) && isBandCoveredForUnaided(gainSource)
}

export function isStrictMeasured(source: ArrowSpeechIndexBandSource): boolean {
  return source === 'measured'
}

export function totalEffectiveImportance(bands: GenericSiiBandResult[]): number {
  return bands.reduce((sum, band) => sum + band.effectiveImportance, 0)
}

export function binauralTotalEffectiveImportance(
  leftBands: GenericSiiBandResult[],
  rightBands: GenericSiiBandResult[],
  table: SiiBandTable,
): number {
  let sum = 0
  for (const freq of table.frequenciesHz) {
    const left = leftBands.find((b) => b.frequencyHz === freq)
    const right = rightBands.find((b) => b.frequencyHz === freq)
    const leftImp = left?.effectiveImportance ?? 0
    const rightImp = right?.effectiveImportance ?? 0
    sum += Math.max(leftImp, rightImp)
  }
  return sum
}

export function computeMonauralSiiRenormalized(
  bands: GenericSiiBandResult[],
  isCovered: (band: GenericSiiBandResult) => boolean,
  totalImportanceWeight: number,
): SiiRenormalizedResult {
  const covered = bands.filter(isCovered)
  const rawSii = covered.reduce((sum, band) => sum + band.weightedAudibility, 0)
  const coveredImportance = covered.reduce((sum, band) => sum + band.effectiveImportance, 0)
  const coverage = totalImportanceWeight > 0 ? coveredImportance / totalImportanceWeight : 0
  const renormalizedSii = coveredImportance > 0 ? rawSii / coveredImportance : 0

  return {
    rawSii,
    renormalizedSii,
    renormalizedSiiPercent: siiToPercent(renormalizedSii),
    coverage,
    bands,
  }
}

export function computeStrictMonauralSii(
  bandInputs: SiiBandInput[],
  thresholdSources: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>>,
  gainSources?: Partial<Record<SiiOctaveFrequency, ArrowSpeechIndexBandSource>>,
): SiiMonauralResult | null {
  if (bandInputs.length !== SII_OCTAVE_FREQUENCIES.length) return null

  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const thSource = thresholdSources[freq]
    if (!isStrictMeasured(thSource ?? 'missing')) return null
    if (gainSources != null) {
      const gSource = gainSources[freq]
      if (!isStrictMeasured(gSource ?? 'missing')) return null
    }
  }

  return computeMonauralSii(bandInputs, thresholdSources)
}

export function buildBandInputsFromThresholdHl(
  thresholdHlByFreq: Partial<Record<SiiOctaveFrequency, number>>,
  insertionGainByFreq?: Partial<Record<SiiOctaveFrequency, number>>,
): SiiBandInput[] {
  const inputs: SiiBandInput[] = []
  for (const freq of SII_OCTAVE_FREQUENCIES) {
    const thresholdHl = thresholdHlByFreq[freq]
    if (thresholdHl == null || !Number.isFinite(thresholdHl)) continue

    const gain = insertionGainByFreq?.[freq] ?? 0
    const equivalentSpl = hlToEquivalentThresholdSpl(thresholdHl, freq) - gain

    inputs.push({
      frequencyHz: freq,
      thresholdSplDb: equivalentSpl,
    })
  }
  return inputs
}

export function buildAllBandInputsFromSourcedThresholds(params: {
  frequencies: readonly number[]
  retsplByFreq: Map<number, number>
  thresholdByFreq: Partial<Record<number, { valueDb: number; source: ArrowSpeechIndexBandSource }>>
  insertionGainByFreq?: Partial<
    Record<number, { valueDb: number; source: ArrowSpeechIndexBandSource }>
  >
}): {
  inputs: GenericSiiBandInput[]
  thresholdSources: Partial<Record<number, ArrowSpeechIndexBandSource>>
  gainSources: Partial<Record<number, ArrowSpeechIndexBandSource>>
} {
  const { frequencies, retsplByFreq, thresholdByFreq, insertionGainByFreq } = params
  const inputs: GenericSiiBandInput[] = []
  const thresholdSources: Partial<Record<number, ArrowSpeechIndexBandSource>> = {}
  const gainSources: Partial<Record<number, ArrowSpeechIndexBandSource>> = {}

  for (const freq of frequencies) {
    const threshold = thresholdByFreq[freq]
    if (threshold == null) continue

    const gainEntry = insertionGainByFreq?.[freq]
    const gain = gainEntry?.valueDb ?? 0
    if (gainEntry != null) {
      gainSources[freq] = gainEntry.source
    }

    thresholdSources[freq] = threshold.source
    const retspl = retsplByFreq.get(freq) ?? 0
    const equivalentSpl = hlToEquivalentThresholdSplForBand(threshold.valueDb, retspl) - gain

    inputs.push({
      frequencyHz: freq,
      thresholdSplDb: equivalentSpl,
    })
  }

  return { inputs, thresholdSources, gainSources }
}

export function computeMonauralSiiFromSpectra(params: {
  speechSplDb: number[]
  noiseSplDb: number[]
  thresholdSplDb: number[]
}): SiiMonauralResult {
  const bandInputs: SiiBandInput[] = SII_OCTAVE_FREQUENCIES.map((freq, index) => ({
    frequencyHz: freq,
    speechSplDb: params.speechSplDb[index]!,
    noiseSplDb: params.noiseSplDb[index]!,
    thresholdSplDb: params.thresholdSplDb[index]!,
  }))
  return computeMonauralSii(bandInputs)
}

/** One-third-octave SII from explicit per-band spectra (for regression anchors). */
export function computePrimaryMonauralSiiFromSpectra(params: {
  speechSplDb: number[]
  noiseSplDb: number[]
  thresholdSplDb: number[]
}): GenericSiiMonauralResult {
  const bandInputs: GenericSiiBandInput[] = SII_THIRD_OCTAVE_BAND_TABLE.frequenciesHz.map(
    (freq, index) => ({
      frequencyHz: freq,
      speechSplDb: params.speechSplDb[index]!,
      noiseSplDb: params.noiseSplDb[index]!,
      thresholdSplDb: params.thresholdSplDb[index]!,
    }),
  )
  return computePrimaryMonauralSii(bandInputs)
}

export function computeBinauralSiiGlimpsing(
  leftBands: GenericSiiBandResult[],
  rightBands: GenericSiiBandResult[],
  table: SiiBandTable,
): number {
  let sii = 0
  for (const freq of table.frequenciesHz) {
    const left = leftBands.find((b) => b.frequencyHz === freq)
    const right = rightBands.find((b) => b.frequencyHz === freq)
    const leftAud = left?.audibility ?? 0
    const rightAud = right?.audibility ?? 0
    const maxAud = Math.max(leftAud, rightAud)
    const importance = left?.effectiveImportance ?? right?.effectiveImportance ?? 0
    sii += importance * maxAud
  }
  return sii
}

export type BinauralRenormalizedResult = {
  renormalizedSii: number
  renormalizedSiiPercent: number
  coverage: number
}

export function computeBinauralSiiGlimpsingRenormalized(
  leftBands: GenericSiiBandResult[],
  rightBands: GenericSiiBandResult[],
  table: SiiBandTable,
  isCovered: (
    freq: number,
    left: GenericSiiBandResult | undefined,
    right: GenericSiiBandResult | undefined,
  ) => boolean,
  totalImportanceWeight: number,
): BinauralRenormalizedResult {
  let rawSii = 0
  let coveredImportance = 0

  for (const freq of table.frequenciesHz) {
    const left = leftBands.find((b) => b.frequencyHz === freq)
    const right = rightBands.find((b) => b.frequencyHz === freq)
    if (!isCovered(freq, left, right)) continue

    const leftAud = left?.audibility ?? 0
    const rightAud = right?.audibility ?? 0
    const maxAud = Math.max(leftAud, rightAud)
    const leftImp = left?.effectiveImportance ?? 0
    const rightImp = right?.effectiveImportance ?? 0
    const importance = Math.max(leftImp, rightImp)
    rawSii += importance * maxAud
    coveredImportance += importance
  }

  const renormalizedSii = coveredImportance > 0 ? rawSii / coveredImportance : 0
  const coverage = totalImportanceWeight > 0 ? coveredImportance / totalImportanceWeight : 0
  return {
    renormalizedSii,
    renormalizedSiiPercent: siiToPercent(renormalizedSii),
    coverage,
  }
}

export function siiToPercent(sii: number): number {
  return Math.round(sii * 1000) / 10
}

export { SII_OCTAVE_BAND_IMPORTANCE, SII_THIRD_OCTAVE_BAND_TABLE }
