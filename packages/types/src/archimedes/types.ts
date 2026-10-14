import type {
  ArchimedesInputs,
  ArchimedesLeverDefinition,
  ArchimedesLeverGroup,
  ArchimedesLeverKey,
} from './levers.js'
import type { VcpPlannerActualsSource } from '../api/vcpPlanner.js'
import type { VcpActualsHorizon } from '../vcp/metrics.js'
import type { VcpPlanMonth } from '../vcp/planMonths.js'

/** Goal-state levers that may be authored per month. Starting conditions are excluded. */
export type VcpMonthlyDriverKey = Exclude<ArchimedesLeverKey, 'activeDatabase'> | 'tpaEnabled'

export type VcpCommittedOutputs = {
  revenuePriv: number
  revenueTpa: number
  unitsPriv: number
  unitsTpa: number
  newBuyersPriv: number
  newBuyersTpa: number
  /** Single staffing number; null when hours are structurally absent (Unattributed). */
  hoursAvailable: number | null
}

export type VcpScenarioMonthOverride = {
  drivers?: Partial<Record<VcpMonthlyDriverKey, number | boolean>>
  outputs?: Partial<VcpCommittedOutputs>
}

export type ArchimedesScenarioInput = {
  id: string
  name: string
  color: string
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled' | 'usedHours', number | boolean>>
  /**
   * Per-scenario throughput mode. When omitted, the request-level
   * `throughputSource` default applies.
   */
  throughputSource?: ArchimedesThroughputSource
  /**
   * Sparse authored months, keyed by `YYYY-MM` (`monthKey`).
   * A month set equal to the inherited goal-state is still stored.
   */
  monthly?: Record<string, VcpScenarioMonthOverride>
  /** Inclusive last operating month (planned retirement). */
  endMonth?: VcpPlanMonth | null
  /** Reserved for planned openings — persist only; no UI this slice. */
  startMonth?: VcpPlanMonth | null
}

/** Scenario payload for simulate requests — display chrome stays in the client. */
export type ArchimedesScenarioSimInput = {
  id: string
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled' | 'usedHours', number | boolean>>
  throughputSource?: ArchimedesThroughputSource
}

/** Which control is the source of truth for the two-way hours↔demand link. */
export type ArchimedesThroughputSource = 'hours' | 'demand'

/** Lever keys (plus usedHours) populated from measured actuals and locked on Current Actuals. */
export type ArchimedesPulledKey = ArchimedesLeverKey | 'usedHours'

export type ArchimedesHydrationCalibrationMethod = 'residual' | 'count'

/**
 * How `existingSeenRate` was chosen during Planner hydration.
 * Residual solves for the hours gap after modelled new + repurchase load;
 * count falls back to existing-patients-seen ÷ active database.
 */
export type ArchimedesHydrationCalibration = {
  method: ArchimedesHydrationCalibrationMethod
  existingSeenRate: number
  /** Measured used provider minutes per month (residual path). */
  measuredUsedMinutesPerMonth?: number
  /** Modelled new + repurchase minutes per month before residual (residual path). */
  modeledNonExistingMinutesPerMonth?: number
}

export type ArchimedesSimulateRequest = {
  base: ArchimedesInputs
  scenarios?: ArchimedesScenarioSimInput[]
  /** @default 36 */
  horizon?: 12 | 24 | 36 | 60
  /** @default 10 */
  tornadoPct?: 5 | 10 | 20
  difficulty?: Partial<Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>>
  /** @default true */
  includeSensitivity?: boolean
  /**
   * Default throughput source for scenarios that omit their own
   * `throughputSource`. Also used for the base line unless
   * `baseThroughputSource` is set.
   * - `'hours'` (default when `usedHours > 0`): scale demand to hit `usedHours`.
   * - `'demand'`: leave demand as-is; echo utilization-derived used hours.
   */
  throughputSource?: ArchimedesThroughputSource
  /**
   * Throughput source for the base/Current line only. Defaults to
   * `throughputSource`. Planner pins this to `'demand'` so Current Actuals
   * project measured opportunity counts.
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
    sim: ArchimedesSimResult
    /** Tornado for this scenario's inputs; null when sensitivity is skipped. */
    sensitivity: ArchimedesSensitivityBundle | null
  }>
  /** Tornado for the baseline inputs. */
  sensitivity: ArchimedesSensitivityBundle | null
  difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>
}

/** One additional simulated line in a planner request (breakout node or max-util row). */
export type ArchimedesPlannerSimulateEntryInput = {
  id: string
  inputs: ArchimedesInputs
  /** Pinned per entry — current nodes use `'demand'`, max-util rows use `'hours'`. */
  throughputSource: ArchimedesThroughputSource
}

/**
 * Planner simulate: pure CPU given a hydrated `base`. Display chrome (name/color)
 * stays in the client; join response scenarios by `id`.
 */
export type ArchimedesPlannerSimulateRequest = {
  base: ArchimedesInputs
  scenarios?: ArchimedesScenarioSimInput[]
  /** Additional lines (breakout nodes, optional max-util rows). Join by `id`. */
  entries?: ArchimedesPlannerSimulateEntryInput[]
  /** Simulation projection length; @default 36 */
  projectionMonths?: 12 | 24 | 36 | 60
  /** @default 10 */
  tornadoPct?: 5 | 10 | 20
  difficulty?: Partial<Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>>
  /** @default true */
  includeSensitivity?: boolean
  /** @default true — tree overview sets false to skip max-util CPU. */
  includeMaxUtilization?: boolean
  /** Default throughput source for scenarios; see ArchimedesSimulateRequest. */
  throughputSource?: ArchimedesThroughputSource
  /** Base/Current line throughput source; see ArchimedesSimulateRequest. */
  baseThroughputSource?: ArchimedesThroughputSource
}

export type ArchimedesPlannerSimulateEntryResult = {
  id: string
  sim: ArchimedesSimResult
  sensitivity: ArchimedesSensitivityBundle | null
}

/** Planner-only simulate response — `maxUtilization` is optional when skipped. */
export type ArchimedesPlannerSimulateResponse = {
  base: ArchimedesSimResult
  maxUtilization?: ArchimedesSimResult
  entries?: ArchimedesPlannerSimulateEntryResult[]
  scenarios: Array<{
    id: string
    sim: ArchimedesSimResult
    sensitivity: ArchimedesSensitivityBundle | null
  }>
  sensitivity: ArchimedesSensitivityBundle | null
  difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>
}

export type ArchimedesPlannerBreakoutNodeKind =
  | 'root'
  | 'network'
  | 'practice'
  | 'operating_unit'
  | 'location'
  | 'unattributed'

export type ArchimedesPlannerBreakoutNode = {
  /** Opaque handle: `root`, `network:<slug>`, `practice:<slug>`, etc. */
  id: string
  kind: ArchimedesPlannerBreakoutNodeKind
  name: string
  parentId: string | null
  /** Public slug of the org / unit / location; null for root and unattributed. */
  slug: string | null
  locationCount: number
  hydratedBase: ArchimedesInputs
  pulledKeys: ArchimedesPulledKey[]
  calibration: ArchimedesHydrationCalibration
}

export type ArchimedesPlannerBreakoutResponse = {
  nodes: ArchimedesPlannerBreakoutNode[]
  periodStart: string
  periodEnd: string
  practiceOrgCount: number
  actualsHorizon: VcpActualsHorizon
  /** Snapshot vs live, all-or-nothing for the whole tree. */
  source?: VcpPlannerActualsSource
}

/** Org-hydrated base for the Planner (cached; actuals change nightly). */
export type ArchimedesPlannerHydrateResponse = {
  hydratedBase: ArchimedesInputs
  /** Lever keys (plus usedHours) populated from non-null org actuals. */
  pulledKeys: ArchimedesPulledKey[]
  periodStart: string
  periodEnd: string
  practiceOrgCount: number
  actualsHorizon: 'T3' | 'T12'
  /** How actuals were assembled — mirrors VcpPlannerActualsResponse.source. */
  source?: VcpPlannerActualsSource
  calibration: ArchimedesHydrationCalibration
}

export type ArchimedesMetaResponse = {
  levers: ArchimedesLeverDefinition[]
  groups: readonly ArchimedesLeverGroup[]
  defaults: ArchimedesInputs
  defaultDifficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
}
