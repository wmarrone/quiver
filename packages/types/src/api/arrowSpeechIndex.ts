import type { AudgConversionSource } from '../audiogram/audgDataV1.js'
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
  /** Hearing level added to internal noise for this band, in dB HL, after aided gain when present. */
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

export type ArrowSpeechIndexPlotDot = {
  frequencyHz: number
  levelDbHl: number
  audible: boolean
  offScale: boolean
}

export type ArrowSpeechIndexPlotThresholdPoint = {
  frequencyHz: number
  levelDbHl: number
  offScale: boolean
}

export type ArrowSpeechIndexBandPlotCoordinates = {
  bandFrequencyHz: number
  thresholdPoint: ArrowSpeechIndexPlotThresholdPoint | null
  dots: ArrowSpeechIndexPlotDot[]
}

export type ArrowSpeechIndexConditionPlotCoordinates = {
  bands: ArrowSpeechIndexBandPlotCoordinates[]
  dots: ArrowSpeechIndexPlotDot[]
  thresholdCurve: ArrowSpeechIndexPlotThresholdPoint[]
}

export type ArrowSpeechIndexConditionThresholdPoint = {
  frequencyHz: number
  levelDbHl: number
  source: Exclude<ArrowSpeechIndexBandSource, 'missing'>
}

export type ArrowSpeechIndexConditionThresholdsHl = {
  left: ArrowSpeechIndexConditionThresholdPoint[]
  right: ArrowSpeechIndexConditionThresholdPoint[]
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
  /** Server-computed effective thresholds per ear in dB HL for this condition. */
  conditionThresholdsHl?: ArrowSpeechIndexConditionThresholdsHl
  /** Pre-computed count-the-dots speech overlay coordinates in dB HL. */
  plotCoordinates?: ArrowSpeechIndexConditionPlotCoordinates
}

export type ArrowSpeechIndexBandProcedure = 'one-third-octave' | 'octave'

export type ArrowSpeechIndexThresholdReference = {
  tableId: string
  verified: boolean
}

export type ArrowSpeechIndexProcedure = {
  standard: 'ANSI S3.5-1997 (R2007)'
  /** Primary Arrow Speech Index band procedure. */
  bandProcedure: ArrowSpeechIndexBandProcedure
  speechLevel: 'normal'
  /** Primary procedure center frequencies (Hz). */
  frequenciesHz: number[]
  /** Secondary strict ANSI SII reference procedure. */
  strictBandProcedure: 'octave'
  /** Strict reference octave centers (Hz). */
  strictFrequenciesHz: number[]
  /** Names the speech-index band table and whether that table has been clinically verified. */
  thresholdReference?: ArrowSpeechIndexThresholdReference
}

export type ArrowSpeechIndexAudiogramLevelSources = {
  measuredHl: number
  convertedFromSpl: Record<AudgConversionSource, number>
  withheldSpl: number
  withheldUnknown: number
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
  /** Integer counts of AC scoring-ear threshold points by level source. */
  audiogramLevelSources?: ArrowSpeechIndexAudiogramLevelSources
}

export type ArrowSpeechIndexComputeResponse = ArrowSpeechIndexPreviewResponse & {
  conditions: Record<ArrowSpeechIndexConditionKey, ArrowSpeechIndexConditionResult>
}
