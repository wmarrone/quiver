export type BullseyeEarSide = 'left' | 'right'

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

export type BullseyeSimulateRequest = {
  measurements: BullseyeMeasurementMaps
  config?: BullseyeConfigOverrides
}

export type BullseyeComputeResponse = {
  inputLevelDbSpl: number
  /** Whether targetRem / actualRem are both SPL ('spl') or REIG vs insertion gain ('gain'). */
  targetRemUnit: 'spl' | 'gain'
  frequencies: number[]
  measurements: {
    audiogram: BullseyeEarFreqMap
    targetRem: BullseyeEarFreqMap
    actualRem: BullseyeEarFreqMap
  }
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
