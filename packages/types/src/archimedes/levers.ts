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
  },
  {
    key: 'atp',
    label: 'Average transaction price (private pay)',
    unit: '$',
    min: 0,
    max: 15000,
    step: 50,
    dir: 1,
    group: 'Conversion',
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
  },
]

/** Lever keys plus usedHours. Hydration writes these; clients cannot. */
export const ARCHIMEDES_PULLED_KEYS = [
  ...ARCHIMEDES_LEVER_DEFINITIONS.map((definition) => definition.key),
  'usedHours',
] as const satisfies readonly (ArchimedesLeverKey | 'usedHours')[]

export type ArchimedesPulledKey = (typeof ARCHIMEDES_PULLED_KEYS)[number]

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
