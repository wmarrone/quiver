import type { ArrowSpeechIndexBandSource } from '@quiver/types'

/** Band procedure variant for SII computation. */
export type SiiBandProcedure = 'octave-shortcut' | 'one-third-octave-full'

export type SiiBandTable = {
  procedure: SiiBandProcedure
  frequenciesHz: readonly number[]
  /** Band importance I_i (sums to 1). */
  importance: readonly number[]
  /** Speech spectrum E_i at normal vocal effort (dB SPL). */
  speechNormalSpl: readonly number[]
  /** Reference internal noise X_i (dB SPL). */
  internalNoiseSpl: readonly number[]
  /** RETSPL for HL → equivalent threshold SPL. */
  retsplDb: readonly number[]
  /** Self-speech masking bandwidth adjustment Delta_i (dB); only for full masking. */
  deltaDb?: readonly number[]
  /** Lower band limit (Hz); only for full masking spread. */
  lowerLimitHz?: readonly number[]
  /** Upper band limit (Hz); only for full masking spread. */
  upperLimitHz?: readonly number[]
}

export type GenericSiiBandInput = {
  frequencyHz: number
  thresholdSplDb: number
  speechSplDb?: number
  noiseSplDb?: number
  conductiveLossDb?: number
}

export type GenericSiiBandResult = {
  frequencyHz: number
  speechSplDb: number
  noiseSplDb: number
  thresholdSplDb: number
  equivalentDisturbanceDb: number
  levelDistortion: number
  audibilityFactor: number
  audibility: number
  importance: number
  effectiveImportance: number
  weightedAudibility: number
  thresholdSource: ArrowSpeechIndexBandSource
}

export function bandWidthHz(table: SiiBandTable, index: number): number {
  const lo = table.lowerLimitHz?.[index]
  const hi = table.upperLimitHz?.[index]
  if (lo != null && hi != null) return hi - lo
  const f = table.frequenciesHz[index]!
  return f * (Math.pow(2, 1 / 6) - Math.pow(2, -1 / 6))
}

export function hlToEquivalentThresholdSplForBand(thresholdHlDb: number, retsplDb: number): number {
  return thresholdHlDb + retsplDb
}

export function importanceByFrequency(table: SiiBandTable): Map<number, number> {
  const map = new Map<number, number>()
  table.frequenciesHz.forEach((freq, index) => {
    map.set(freq, table.importance[index]!)
  })
  return map
}

export function retsplByFrequency(table: SiiBandTable): Map<number, number> {
  const map = new Map<number, number>()
  table.frequenciesHz.forEach((freq, index) => {
    map.set(freq, table.retsplDb[index]!)
  })
  return map
}

export function tableImportanceSum(table: SiiBandTable): number {
  return table.importance.reduce((sum, value) => sum + value, 0)
}

export function speechSplByFrequency(table: SiiBandTable): Map<number, number> {
  const map = new Map<number, number>()
  table.frequenciesHz.forEach((freq, index) => {
    map.set(freq, table.speechNormalSpl[index]!)
  })
  return map
}
