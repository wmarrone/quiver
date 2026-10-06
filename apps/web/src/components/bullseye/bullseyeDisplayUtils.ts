import type {
  BullseyeBandId,
  BullseyeComputeResponse,
  BullseyePreviewResponse,
} from '@quiver/types'

const EMPTY_BAND = {
  name: '',
  minHz: 0,
  maxHz: 0,
  over: 0,
  under: 0,
  total: 0,
  selectedError: null as 'over' | 'under' | null,
}

const EMPTY_BANDS: Record<BullseyeBandId, typeof EMPTY_BAND> = {
  low: { ...EMPTY_BAND, name: 'Low Frequency', minHz: 250, maxHz: 750 },
  mid: { ...EMPTY_BAND, name: 'Medium Frequency', minHz: 1000, maxHz: 2000 },
  high: { ...EMPTY_BAND, name: 'High Frequency', minHz: 3000, maxHz: 8000 },
}

/** Build a compute-shaped payload so measurement tables can render preview data without a score. */
export function previewToDisplayResult(preview: BullseyePreviewResponse): BullseyeComputeResponse {
  return {
    inputLevelDbSpl: preview.inputLevelDbSpl,
    targetRemUnit: preview.targetRemUnit,
    frequencies: preview.frequencies,
    measurements: preview.measurements,
    targetProvenance: preview.targetProvenance,
    perFrequency: {},
    bands: EMPTY_BANDS,
    highlight: {
      bandId: null,
      sign: null,
      ring: 0,
      totalError: 0,
    },
    chart: {
      rings: preview.chart.rings,
      breakpoints: [...preview.chart.breakpoints],
    },
  }
}
