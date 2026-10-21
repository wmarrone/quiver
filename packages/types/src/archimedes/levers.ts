export type ArchimedesLeverKey =
  | 'availNew'
  | 'availableHours'
  | 'closeRate'
  | 'atp'
  | 'tpaNew'
  | 'tpaCloseRate'
  | 'tpaFitFee'
  | 'tpaAddlRevenue'
  | 'tpaTimeHelped'
  | 'repurchaseRate'
  | 'declineRate'
  | 'timeNewHelped'
  | 'timeNewNotHelped'
  | 'timeOnExisting'
  | 'activeDatabase'

export const ARCHIMEDES_LEVER_GROUPS = [
  'Demand',
  'Capacity',
  'Efficiency',
  'Conversion',
  'Retention',
] as const

export type ArchimedesLeverGroup = (typeof ARCHIMEDES_LEVER_GROUPS)[number]

export type ArchimedesLeverDefinition = {
  key: ArchimedesLeverKey
  label: string
  unit: string
  min: number
  max: number
  step: number
  dir: 1 | -1
  group: ArchimedesLeverGroup
  help: string
  minExpected?: number
}

/** TPA lever keys — used when filtering sensitivity / hiding TPA column. */
export const ARCHIMEDES_TPA_LEVER_KEYS = [
  'tpaNew',
  'tpaCloseRate',
  'tpaFitFee',
  'tpaAddlRevenue',
  'tpaTimeHelped',
] as const satisfies readonly ArchimedesLeverKey[]

export type ArchimedesLeverRowSpec = {
  privateKey?: ArchimedesLeverKey
  tpaKey?: ArchimedesLeverKey
}

/**
 * Ordered lever rows per group for the Calculator/Planner form.
 * When TPA is enabled, `privateKey` and `tpaKey` render as side-by-side columns.
 * Capacity `usedHours` is a synthetic control (not a lever key) and is rendered
 * separately in the workspace.
 */
export const ARCHIMEDES_LEVER_ROWS: Readonly<
  Record<ArchimedesLeverGroup, readonly ArchimedesLeverRowSpec[]>
> = {
  Demand: [{ privateKey: 'availNew', tpaKey: 'tpaNew' }],
  Capacity: [],
  Efficiency: [
    { privateKey: 'timeNewHelped', tpaKey: 'tpaTimeHelped' },
    { privateKey: 'timeNewNotHelped' },
    { privateKey: 'timeOnExisting' },
  ],
  Conversion: [
    { privateKey: 'closeRate', tpaKey: 'tpaCloseRate' },
    { privateKey: 'atp', tpaKey: 'tpaFitFee' },
    { tpaKey: 'tpaAddlRevenue' },
  ],
  Retention: [
    { privateKey: 'repurchaseRate' },
    { privateKey: 'declineRate' },
    { privateKey: 'activeDatabase' },
  ],
}

export const ARCHIMEDES_LEVER_DEFINITIONS: readonly ArchimedesLeverDefinition[] = [
  {
    key: 'availNew',
    label: 'New private-pay opportunities',
    unit: 'per month',
    min: 0,
    max: 200,
    step: 1,
    dir: 1,
    group: 'Demand',
    help: 'New private-pay patient opportunities each month. Usually the easiest lever to grow — but adds nothing if the provider is already fully booked. In the Planner, new patients are split by booked channel (the payer channel on the appointment type). When booked-channel counts are missing, the split falls back to the billed HAID unit mix instead.',
  },
  {
    key: 'availableHours',
    label: 'Provider hours available',
    unit: 'hrs / month',
    min: 0,
    max: 400,
    step: 1,
    dir: 1,
    group: 'Capacity',
    help: 'Provider hours available for patient care each month. Raising this usually means hiring or extending schedules.',
  },
  {
    key: 'closeRate',
    label: 'Close rate',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
    dir: 1,
    group: 'Conversion',
    help: 'Share of new opportunities that close to a sale. Usually the hardest lever to move.',
  },
  {
    key: 'atp',
    label: 'Avg transaction price',
    unit: '$',
    min: 0,
    max: 15000,
    step: 50,
    dir: 1,
    group: 'Conversion',
    help: 'Average price of a private-pay hearing-aid sale. In the Planner, this is hydrated from billed-private HAID invoices (no managed-care plan on the invoice or a payment) when available.',
  },
  {
    key: 'tpaNew',
    label: 'New TPA patients',
    unit: 'per month',
    min: 0,
    max: 200,
    step: 1,
    dir: 1,
    group: 'Demand',
    help: 'New TPA (insurance-funded) patient opportunities each month. Your TPA share of new patients is calculated from this and your private-pay opportunities. In the Planner, the TPA count uses the booked channel. TPA patients still take provider time but earn a fitting fee instead of the full transaction price. (Excluded from the lever ranking because "more TPA volume" can help or hurt — test it with a scenario tab.)',
  },
  {
    key: 'tpaCloseRate',
    label: 'TPA fit rate',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
    dir: 1,
    group: 'Conversion',
    help: 'Share of booked-TPA new-patient opportunities that result in a fitting (any HAID close within 90 days). Often higher than the private close rate because funding is already in place. Measured from appointment-type payer-channel mapping — unmapped appointment types default to private, so the TPA denominator depends on mapping completeness.',
  },
  {
    key: 'tpaFitFee',
    label: 'TPA fitting fee',
    unit: '$',
    min: 0,
    max: 5000,
    step: 25,
    dir: 1,
    group: 'Conversion',
    help: 'Fee the provider collects per TPA fitting — typically $400–$1,300, around $650 on average. The bulk of the transaction happens directly between the patient and the payer. In the Planner, this is hydrated from FEE lines mapped as TPA fitting fee when available.',
  },
  {
    key: 'tpaAddlRevenue',
    label: 'TPA add-on services',
    unit: '$ / patient',
    min: 0,
    max: 3000,
    step: 25,
    dir: 1,
    group: 'Conversion',
    help: 'Additional billable services per TPA patient after the fitting, if your arrangement allows it. In the Planner, this is hydrated from FEE lines mapped as TPA add-on when available.',
  },
  {
    key: 'tpaTimeHelped',
    label: 'Time / TPA fitting',
    unit: 'minutes',
    min: 0,
    max: 1200,
    step: 5,
    dir: -1,
    group: 'Efficiency',
    help: 'Total provider minutes per TPA fitting. Set it equal to a private fitting for a same-care model, or lower to model a minimized TPA service. In the Planner, this is hydrated from visit time for helped new patients whose qualifying HAID invoice is managed-care when available.',
  },
  {
    key: 'repurchaseRate',
    label: 'Database repurchase',
    unit: '% / month',
    min: 0,
    max: 10,
    step: 0.1,
    dir: 1,
    group: 'Retention',
    help: 'Share of your existing active database that repurchases each month (typically around the 4-year mark). In the Planner, this is the measured repurchase rate for the window (share of repurchase opportunities that bought within 90 days) divided by the number of months in the window.',
  },
  {
    key: 'declineRate',
    label: 'Database decline',
    unit: '%',
    min: 0,
    max: 60,
    step: 0.5,
    dir: -1,
    group: 'Retention',
    help: 'Rate at which patients leave your active database. Lower is better. Choose whether this rate is per year or per month.',
  },
  {
    key: 'timeNewHelped',
    label: 'Time / helped new patient',
    unit: 'minutes',
    min: 0,
    max: 1200,
    step: 5,
    dir: -1,
    group: 'Efficiency',
    help: 'Total minutes (including follow-ups) spent in the first year with a new patient who was helped.',
  },
  {
    key: 'timeNewNotHelped',
    label: 'Time / not-helped new pt',
    unit: 'minutes',
    min: 0,
    max: 600,
    step: 5,
    dir: -1,
    group: 'Efficiency',
    help: 'Total minutes spent with a new patient who did not receive help.',
  },
  {
    key: 'timeOnExisting',
    label: 'Time / existing patient',
    unit: 'min / year',
    min: 0,
    max: 240,
    step: 5,
    dir: -1,
    group: 'Efficiency',
    help: 'Annual maintenance minutes per existing patient. Lower frees capacity but may hurt retention. Recommended minimum is 30 min/yr.',
    minExpected: 30,
  },
  {
    key: 'activeDatabase',
    label: 'Active database size',
    unit: 'patients',
    min: 0,
    max: 10000,
    step: 10,
    dir: 1,
    group: 'Retention',
    help: 'Distinct patients seen in the last 18 months. Hard to set directly — it is largely an OUTPUT of the other levers over time. Use it as a starting point.',
  },
]

export const ARCHIMEDES_LEVER_DEFINITION_BY_KEY: Readonly<
  Record<ArchimedesLeverKey, ArchimedesLeverDefinition>
> = Object.fromEntries(ARCHIMEDES_LEVER_DEFINITIONS.map((d) => [d.key, d])) as Record<
  ArchimedesLeverKey,
  ArchimedesLeverDefinition
>

/** Synthetic Capacity control — not a ranked lever key. */
export const ARCHIMEDES_USED_HOURS_DEFINITION = {
  label: 'Provider hours used',
  unit: 'hrs / month',
  help: 'Provider hours currently used for patient care each month.',
  min: 0,
  max: 400,
  step: 1,
} as const

export type ArchimedesUsedHoursDefinition = typeof ARCHIMEDES_USED_HOURS_DEFINITION

export type ArchimedesInputs = Record<ArchimedesLeverKey, number> & {
  declineIsAnnual: boolean
  tpaEnabled: boolean
  /**
   * Target provider hours used per month (throughput control).
   * When > 0 and throughput resolution is active, demand (`availNew`/`tpaNew`)
   * is scaled to fill this many hours at the current mix.
   * When <= 0, throughput mode is off and demand drives utilization.
   */
  usedHours: number
  /**
   * Existing-visit-load calibration factor. Existing-patient provider load is
   * `activeDatabase × existingSeenRate × (timeOnExisting / 12)` per month.
   *
   * Defaults to `1` (every active-database patient is seen once per year). The Planner
   * prefers to solve it from the hours residual — measured used hours minus
   * modelled new + repurchase load — so measured opportunity counts reproduce
   * measured utilization. Falls back to
   * `existingPatientsSeenActual / activeDatabase` when residual inputs are
   * missing or capacity-clipped. `timeOnExisting` stays a live lever.
   */
  existingSeenRate?: number
}
