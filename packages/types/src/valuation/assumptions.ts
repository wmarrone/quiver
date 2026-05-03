/** Scalar drivers (legacy assumption rows 40–50 except 44/45 which are computed line items). */
export const ASSUMPTION_CODES = [
  'patients_per_month',
  'binaural_rate_pct',
  'ha_asp',
  'ha_cogs_per_unit',
  'tpa_patients_per_month',
  'tpa_binaural_rate_pct',
  'tpa_dispense_fee',
  'revenue_improvement_pct',
  'cogs_improvement_pct',
] as const

export type AssumptionCode = (typeof ASSUMPTION_CODES)[number]

export type AssumptionUnit = 'count' | 'currency' | 'percent'

export type AssumptionMeta = {
  label: string
  unit: AssumptionUnit
  /** When true, multi rollup multiplies resolved value by locationCount unless overridden. */
  scalesWithLocations: boolean
  editable: boolean
}

export const ASSUMPTION_META: Record<AssumptionCode, AssumptionMeta> = {
  patients_per_month: {
    label: 'Patients',
    unit: 'count',
    scalesWithLocations: true,
    editable: true,
  },
  binaural_rate_pct: {
    label: 'Binaural rate',
    unit: 'percent',
    scalesWithLocations: false,
    editable: true,
  },
  ha_asp: {
    label: 'Hearing Aid avg. selling price (ASP)',
    unit: 'currency',
    scalesWithLocations: false,
    editable: true,
  },
  ha_cogs_per_unit: {
    label: 'Hearing Aid COGS',
    unit: 'currency',
    scalesWithLocations: false,
    editable: true,
  },
  tpa_patients_per_month: {
    label: 'Patients (TPA)',
    unit: 'count',
    scalesWithLocations: true,
    editable: true,
  },
  tpa_binaural_rate_pct: {
    label: 'Binaural rate (TPA)',
    unit: 'percent',
    scalesWithLocations: false,
    editable: true,
  },
  tpa_dispense_fee: {
    label: 'Dispense fee per unit',
    unit: 'currency',
    scalesWithLocations: false,
    editable: true,
  },
  revenue_improvement_pct: {
    label: 'Revenue Improvement',
    unit: 'percent',
    scalesWithLocations: false,
    editable: true,
  },
  cogs_improvement_pct: {
    label: 'Cost of Goods Sold',
    unit: 'percent',
    scalesWithLocations: false,
    editable: true,
  },
}
