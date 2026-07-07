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

export type ArrowSpeechIndexBandAudibility = {
  frequencyHz: number
  audibility: number | null
}

export type ArrowSpeechIndexEarScore = {
  /** SII as 0–100 percentage, null when not computable for this ear. */
  percent: number | null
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
    percent: number | null
  }
}

export type ArrowSpeechIndexProcedure = {
  standard: 'ANSI S3.5-2007'
  bandProcedure: 'octave'
  speechLevel: 'normal'
  frequenciesHz: number[]
}

export type ArrowSpeechIndexComputeRequest = {
  patientSlug: string
  audgMeasureSlug: string
  remsMeasureSlug: string
}

export type ArrowSpeechIndexPreviewRequest = ArrowSpeechIndexComputeRequest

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
  targetProvenance?: {
    source: 'session' | 'prior_session'
    priorRemMeasureSlug?: string
    priorMeasureDate?: string
  }
}

export type ArrowSpeechIndexComputeResponse = ArrowSpeechIndexPreviewResponse & {
  conditions: Record<ArrowSpeechIndexConditionKey, ArrowSpeechIndexConditionResult>
}
