import type { BullseyeMeasurementMaps } from './bullseye.js'

export type ArrowSpeechIndexEarSide = 'left' | 'right'

export type ArrowSpeechIndexConditionKey = 'unaided' | 'aidedToTarget' | 'actualAided'

export type ArrowSpeechIndexIssueCode =
  | 'missing_audiogram'
  | 'missing_rem_data'
  | 'missing_targets'
  | 'missing_actual'
  | 'partial_frequency'
  | 'cross_level_stimulus'

export type ArrowSpeechIndexIssue = {
  code: ArrowSpeechIndexIssueCode
  severity: 'error' | 'warning' | 'info'
  message: string
  condition?: ArrowSpeechIndexConditionKey
}

export type ArrowSpeechIndexBandSource = 'measured' | 'interpolated' | 'missing'

export type ArrowSpeechIndexBandAudibility = {
  frequencyHz: number
  audibility: number | null
  /** How the threshold/gain for this band was resolved. */
  source: ArrowSpeechIndexBandSource
  /** Equivalent SPL threshold used in the SII engine (dB SPL). */
  thresholdSplDb: number | null
  /** Speech spectrum level at this band (dB SPL). */
  speechSplDb: number | null
  /** Effective band importance after Arrow overlay (0–1). */
  importance: number | null
}

export type ArrowSpeechIndexEarScore = {
  /** Primary Arrow Speech Index (renormalized to covered bands), 0–100%; null when not computable. */
  percent: number | null
  /** Strict ANSI S3.5 SII when all six octave centers are measured; otherwise null. */
  strictSiiPercent: number | null
  /** Fraction of total band-importance weight covered (0–1). */
  coverage: number
  bands: ArrowSpeechIndexBandAudibility[]
}

export type ArrowSpeechIndexConditionResult = {
  key: ArrowSpeechIndexConditionKey
  label: string
  available: boolean
  dataNeededReason: string | null
  perEar: {
    left: ArrowSpeechIndexEarScore
    right: ArrowSpeechIndexEarScore
  }
  /** Binaural headline from better-ear glimpsing (per-band max audibility). */
  binaural: {
    /** Primary Arrow Speech Index (renormalized). */
    percent: number | null
    strictSiiPercent: number | null
    coverage: number
  }
}

export type ArrowSpeechIndexBandProcedure = 'one-third-octave' | 'octave'

export type ArrowSpeechIndexProcedure = {
  standard: 'ANSI S3.5-2007'
  /** Primary Arrow Speech Index band procedure. */
  bandProcedure: ArrowSpeechIndexBandProcedure
  speechLevel: 'normal'
  /** Primary procedure center frequencies (Hz). */
  frequenciesHz: number[]
  /** Secondary strict ANSI SII reference procedure. */
  strictBandProcedure: 'octave'
  /** Strict reference octave centers (Hz). */
  strictFrequenciesHz: number[]
}

export type ArrowSpeechIndexComputeRequest = {
  patientSlug: string
  audgMeasureSlug: string
  remsMeasureSlug: string
}

export type ArrowSpeechIndexPreviewRequest = ArrowSpeechIndexComputeRequest

export type ArrowSpeechIndexSimulateRequest = {
  measurements: BullseyeMeasurementMaps
}

export type ArrowSpeechIndexPreviewResponse = {
  procedure: ArrowSpeechIndexProcedure
  issues: ArrowSpeechIndexIssue[]
  canCompute: boolean
  /** True when at least unaided can be computed. */
  hasAudiogram: boolean
  hasRemData: boolean
  inputLevelDbSpl: number
  frequencies: number[]
  measurements: {
    audiogram: { left: Record<string, number | null>; right: Record<string, number | null> }
    targetRem: { left: Record<string, number | null>; right: Record<string, number | null> }
    actualRem: { left: Record<string, number | null>; right: Record<string, number | null> }
  }
  /** Per-band resolution method for preview transparency. */
  measurementSources: {
    audiogram: {
      left: Record<string, ArrowSpeechIndexBandSource>
      right: Record<string, ArrowSpeechIndexBandSource>
    }
    targetRem: {
      left: Record<string, ArrowSpeechIndexBandSource>
      right: Record<string, ArrowSpeechIndexBandSource>
    }
    actualRem: {
      left: Record<string, ArrowSpeechIndexBandSource>
      right: Record<string, ArrowSpeechIndexBandSource>
    }
  }
  targetProvenance?: {
    source: 'session' | 'prior_session'
    priorRemMeasureSlug?: string
    priorMeasureDate?: string
  }
}

export type ArrowSpeechIndexComputeResponse = ArrowSpeechIndexPreviewResponse & {
  conditions: Record<ArrowSpeechIndexConditionKey, ArrowSpeechIndexConditionResult>
}
