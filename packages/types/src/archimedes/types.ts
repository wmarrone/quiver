import type {
  ArchimedesInputs,
  ArchimedesLeverDefinition,
  ArchimedesLeverGroup,
  ArchimedesLeverKey,
} from './levers.js'

export type ArchimedesScenarioInput = {
  id: string
  name: string
  color: string
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled' | 'usedHours', number | boolean>>
}

/** Which control is the source of truth for the two-way hours↔demand link. */
export type ArchimedesThroughputSource = 'hours' | 'demand'

export type ArchimedesSimulateRequest = {
  base: ArchimedesInputs
  scenarios?: ArchimedesScenarioInput[]
  /** @default 36 */
  horizon?: 12 | 24 | 36 | 60
  /** @default 10 */
  tornadoPct?: 5 | 10 | 20
  difficulty?: Partial<Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>>
  /** @default true */
  includeSensitivity?: boolean
  /**
   * Two-way throughput link source (applies to scenarios and, unless
   * `baseThroughputSource` is set, to the base/Current line).
   * - `'hours'` (default when `usedHours > 0`): scale demand to hit `usedHours`.
   * - `'demand'`: leave demand as-is; echo utilization-derived used hours.
   */
  throughputSource?: ArchimedesThroughputSource
  /**
   * Throughput source for the base/Current line only. Defaults to
   * `throughputSource`. Set to `'hours'` to pin Current to "continue at the
   * measured used hours" regardless of the scenario-editing toggle.
   */
  baseThroughputSource?: ArchimedesThroughputSource
}

export type ArchimedesMonthPoint = {
  month: number
  DB: number
  revenue: number
  cumRev: number
  revPriv: number
  revTpa: number
  newBuyers: number
  fitsTpa: number
  buyersPriv: number
  repurchasers: number
  /** Private-pay HAID units this month (new buyers + repurchase). */
  haidPriv: number
  /** TPA HAID units this month (fits + repurchase). */
  haidTpa: number
  wasted: number
  wastedPriv: number
  wastedTpa: number
  util: number
}

export type ArchimedesSimResult = {
  series: ArchimedesMonthPoint[]
  cumRev: number
  monthlyNow: number
  annualNow: number
  finalMonthly: number
  finalAnnual: number
  finalDB: number
  utilNow: number
  finalUtil: number
  wastedNow: number
  totalWasted: number
  wastedPrivNow: number
  wastedTpaNow: number
  /** Monthly private-pay HAID run-rate at month 1. */
  haidPrivNow: number
  /** Monthly TPA HAID run-rate at month 1. */
  haidTpaNow: number
  /** Monthly private-pay HAID run-rate at horizon. */
  haidPrivFinal: number
  /** Monthly TPA HAID run-rate at horizon. */
  haidTpaFinal: number
  revPerHourNow: number
  tpaRevShareNow: number
  /** Demand after throughput resolution (equals input when mode is off). */
  availNewResolved: number
  tpaNewResolved: number
  /** Hours used implied by the sim (`utilNow * availableHours`). */
  usedHoursResolved: number
}

export type ArchimedesSensitivityRow = {
  key: ArchimedesLeverKey
  label: string
  impact: number
  adjusted: number
  diff: number
}

export type ArchimedesSensitivityBundle = {
  raw: ArchimedesSensitivityRow[]
  adjusted: ArchimedesSensitivityRow[]
  tornadoPct: number
}

export type ArchimedesSimulateResponse = {
  base: ArchimedesSimResult
  /** Base inputs with `usedHours` pinned to `availableHours` (Max Utilization). */
  maxUtilization: ArchimedesSimResult
  scenarios: Array<{
    id: string
    name: string
    color: string
    sim: ArchimedesSimResult
    /** Tornado for this scenario's inputs; null when sensitivity is skipped. */
    sensitivity: ArchimedesSensitivityBundle | null
  }>
  /** Tornado for the baseline inputs. */
  sensitivity: ArchimedesSensitivityBundle | null
  difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>
}

/** Org-hydrated planner simulate: actuals window + optional user overrides. */
export type ArchimedesPlannerSimulateRequest = {
  /** Actuals window (T3 = 3 months, T12 = 12 months). */
  horizon: 'T3' | 'T12'
  /** User edits layered on the server-hydrated base. */
  overrides?: Partial<ArchimedesInputs>
  scenarios?: ArchimedesScenarioInput[]
  /** Simulation projection length; @default 36 */
  projectionMonths?: 12 | 24 | 36 | 60
  /** @default 10 */
  tornadoPct?: 5 | 10 | 20
  difficulty?: Partial<Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>>
  /** @default true */
  includeSensitivity?: boolean
  /** Two-way throughput link source; see ArchimedesSimulateRequest. */
  throughputSource?: ArchimedesThroughputSource
  /** Base/Current line throughput source; see ArchimedesSimulateRequest. */
  baseThroughputSource?: ArchimedesThroughputSource
}

export type ArchimedesPlannerSimulateResponse = ArchimedesSimulateResponse & {
  hydratedBase: ArchimedesInputs
  /** Lever keys populated from non-null org actuals for this window. */
  pulledKeys: ArchimedesLeverKey[]
  periodStart: string
  periodEnd: string
  practiceOrgCount: number
  actualsHorizon: 'T3' | 'T12'
}

export type ArchimedesMetaResponse = {
  levers: ArchimedesLeverDefinition[]
  groups: readonly ArchimedesLeverGroup[]
  defaults: ArchimedesInputs
  defaultDifficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
}
