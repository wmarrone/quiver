/** Small / large clinic profile, or multi-location rollup. */
export type LocationSize = 'small' | 'large' | 'multi'

export type ParameterType = 'Amount' | 'Percentage' | 'Calculated'

/** One row from the legacy parameter + parameter_schema join. */
export type Parameter = {
  parameter_id: number
  sequence: number
  category: string
  sub_category: string
  head: string
  type: ParameterType
  small: number
  large: number
}

/** User overrides keyed by parameter_id (numeric keys only). */
export type ParameterOverrides = Record<number, number>

/** P&L Summary improvement / pro forma drivers persisted per location size. */
export type PnlSummaryDeltas = {
  1: number
  2: number
  4: number
  5: number
  6: number
  7: number
  10: number
  12: number
}

export type ValuationStorageSnapshot = {
  parameter_small: ParameterOverrides | null
  parameter_large: ParameterOverrides | null
  parameter_multi: ParameterOverrides | null
  pnlsummary_small: PnlSummaryDeltas | null
  pnlsummary_large: PnlSummaryDeltas | null
  pnlsummary_multi: PnlSummaryDeltas | null
  epaMultipliers: number[] | null
}
