import type { AudgConversionSource } from '../audiogram/audgDataV1.js'

export type BullseyeEarSide = 'left' | 'right'

export type BullseyeAudiogramConvertedMap = Record<
  BullseyeEarSide,
  Record<string, AudgConversionSource>
>

export type BullseyeSign = 'over' | 'under' | 'perfect'

export type BullseyeBandId = 'low' | 'mid' | 'high'

/** Per-ear values keyed by frequency Hz as string. */
export type BullseyeEarFreqMap = {
  left: Record<string, number | null>
  right: Record<string, number | null>
}

export type BullseyeEarCalc = {
  diff: number | null
  absError: number | null
  wtError: number | null
  sign: BullseyeSign | null
}

export type BullseyeBandSummary = {
  name: string
  minHz: number
  maxHz: number
  over: number
  under: number
  total: number
  selectedError: 'over' | 'under' | null
}

export type BullseyeConfigOverrides = {
  rings?: number
  breakpoints?: number[]
  weights?: Record<string, number>
}

export type BullseyeMeasurementMaps = {
  audiogram: BullseyeEarFreqMap
  targetRem: BullseyeEarFreqMap
  actualRem: BullseyeEarFreqMap
}

export type BullseyeComputeRequest = {
  patientSlug: string
  audgMeasureSlug: string
  remsMeasureSlug: string
  config?: BullseyeConfigOverrides
}

/** Same body as compute — inspects REM/AUDG without scoring. */
export type BullseyePreviewRequest = BullseyeComputeRequest

export type BullseyeIssueCode =
  | 'missing_rem_data'
  | 'missing_targets'
  | 'missing_actual'
  | 'partial_frequency'

export type BullseyeIssue = {
  code: BullseyeIssueCode
  severity: 'error' | 'warning'
  message: string
}

export type BullseyePreviewResponse = {
  inputLevelDbSpl: number
  targetRemUnit: 'gain'
  frequencies: number[]
  measurements: BullseyeComputeResponse['measurements']
  targetProvenance?: BullseyeTargetProvenance
  issues: BullseyeIssue[]
  canCompute: boolean
  chart: {
    rings: number
    breakpoints: number[]
  }
}

/** `GET /api/bullseye/defaults` — platform default chart, no weights. */
export type BullseyeDefaultsResponse = {
  chart: {
    rings: number
    breakpoints: number[]
  }
}

export type BullseyeSimulateRequest = {
  measurements: BullseyeMeasurementMaps
  config?: BullseyeConfigOverrides
}

export type BullseyeTargetProvenance = {
  source: 'session' | 'prior_session'
  priorRemMeasureSlug?: string
  priorMeasureDate?: string
}

export type BullseyeComputeResponse = {
  inputLevelDbSpl: number
  /** Always 'gain' — targetRem and actualRem are NAL REIG targets vs actual REIG (dB). */
  targetRemUnit: 'gain'
  frequencies: number[]
  measurements: {
    audiogram: BullseyeEarFreqMap
    targetRem: BullseyeEarFreqMap
    actualRem: BullseyeEarFreqMap
    reugGain: BullseyeEarFreqMap
    reagGain: BullseyeEarFreqMap
    /** Present when imported REM lacks I/O — unaided eardrum SPL (REUR). */
    reurSpl: BullseyeEarFreqMap
    /** Present when imported REM lacks I/O — aided eardrum SPL (REAR). */
    rearSpl: BullseyeEarFreqMap
    /** Stored SPL-to-HL conversion source per ear and frequency cell, when converted. */
    audiogramConverted?: BullseyeAudiogramConvertedMap
  }
  targetProvenance?: BullseyeTargetProvenance
  perFrequency: Record<
    string,
    {
      normalizedWeight: number
      left: BullseyeEarCalc
      right: BullseyeEarCalc
    }
  >
  bands: Record<BullseyeBandId, BullseyeBandSummary>
  highlight: {
    bandId: BullseyeBandId | null
    sign: 'over' | 'under' | null
    ring: number
    totalError: number
  }
  chart: {
    rings: number
    breakpoints: number[]
  }
}
