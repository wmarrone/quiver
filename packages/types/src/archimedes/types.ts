import type { ArchimedesInputs, ArchimedesLeverDefinition, ArchimedesLeverKey } from './levers.js'

export type ArchimedesScenarioInput = {
  id: string
  name: string
  color: string
  vals: Partial<Record<ArchimedesLeverKey | 'tpaEnabled', number | boolean>>
}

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
  /** `'base'` or a scenario id — which tab sensitivity runs on */
  activeId?: string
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
  revPerHourNow: number
  tpaRevShareNow: number
}

export type ArchimedesSensitivityRow = {
  key: ArchimedesLeverKey
  label: string
  impact: number
  adjusted: number
  diff: number
}

export type ArchimedesSimulateResponse = {
  base: ArchimedesSimResult
  scenarios: Array<{ id: string; name: string; color: string; sim: ArchimedesSimResult }>
  sensitivity: {
    raw: ArchimedesSensitivityRow[]
    adjusted: ArchimedesSensitivityRow[]
    tornadoPct: number
  } | null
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
  /** `'base'` or a scenario id — which tab sensitivity runs on */
  activeId?: string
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
  groups: readonly string[]
  defaults: ArchimedesInputs
  defaultDifficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
}
