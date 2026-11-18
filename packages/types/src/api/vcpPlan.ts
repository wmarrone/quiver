import type {
  ArchimedesInputs,
  ArchimedesLeverKey,
  ArchimedesPulledKey,
} from '../archimedes/levers.js'
import type {
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesThroughputSource,
  VcpCommittedOutputs,
} from '../archimedes/types.js'
import type { VcpActualsHorizon } from '../vcp/metrics.js'
import { monthKey } from '../vcp/planMonths.js'
import type { VcpPlanKind, VcpPlanStatus } from '../vcp/planStatuses.js'

export type VcpPlanUnitModel = {
  base: ArchimedesInputs
  scenarios?: ArchimedesScenarioInput[]
  /** Which scenario is the chosen goal vector; omit/null = use `base`. */
  activeScenarioId?: string | null
  difficulty?: Partial<Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>>
  tornadoPct?: 5 | 10 | 20
  throughputSource?: ArchimedesThroughputSource
  /**
   * Lever keys hydration filled from measured actuals. The server writes this.
   * A missing list means the provenance is unknown.
   */
  pulledKeys?: readonly ArchimedesPulledKey[]
}

export type VcpPlanUnitResponse = {
  slug: string
  label: string
  groupSlug: string | null
  targetOrgId: number | null
  targetOrgSlug: string | null
  targetOrgName: string | null
  locationId: number | null
  locationSlug: string | null
  locationName: string | null
  operatingUnitId: number | null
  operatingUnitSlug: string | null
  operatingUnitName: string | null
  /** Derived from scopeKey `org:{id}:unattributed`; never bind with locationId 0. */
  unattributed: boolean
  scopeKey: string | null
  model: VcpPlanUnitModel
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type VcpPlanGroupResponse = {
  slug: string
  name: string
  parentGroupSlug: string | null
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export type VcpPlanListItem = {
  slug: string
  name: string
  status: VcpPlanStatus
  kind: VcpPlanKind
  startDate: string | null
  endDate: string | null
  projectionMonths: 12 | 24 | 36 | 60
  unitCount: number
  groupCount: number
  createdAt: string
  updatedAt: string
}

export type VcpPlanDetailResponse = {
  slug: string
  name: string
  status: VcpPlanStatus
  kind: VcpPlanKind
  startDate: string | null
  endDate: string | null
  projectionMonths: 12 | 24 | 36 | 60
  publishedRevisionNumber: number | null
  draftRevisionNumber: number | null
  defaultModel: VcpPlanUnitModel | null
  notes: string | null
  groups: VcpPlanGroupResponse[]
  units: VcpPlanUnitResponse[]
  createdAt: string
  updatedAt: string
}

export type VcpPlanListResponse = {
  plans: VcpPlanListItem[]
}

export type CreateVcpPlanRequest = {
  name: string
  kind?: VcpPlanKind
  /** UTC first-of-month ISO date (`YYYY-MM-01`). Required. */
  startDate: string
  projectionMonths?: 12 | 24 | 36 | 60
  defaultModel?: VcpPlanUnitModel | null
  notes?: string | null
  /** Optional initial unbound root unit. */
  initialUnit?: {
    label: string
    model?: VcpPlanUnitModel
  }
}

export type PatchVcpPlanRequest = {
  name?: string
  /** UTC first-of-month ISO date (`YYYY-MM-01`). */
  startDate?: string
  projectionMonths?: 12 | 24 | 36 | 60
  defaultModel?: VcpPlanUnitModel | null
  notes?: string | null
}

export type SetVcpPlanStatusRequest = {
  status: VcpPlanStatus
}

export type VcpPlanRevisionStatus = 'draft' | 'published' | 'discarded'

export type VcpPlanRevisionListItem = {
  revisionNumber: number
  status: VcpPlanRevisionStatus
  createdAt: string
  publishedAt: string | null
}

export type VcpPlanRevisionListResponse = {
  publishedRevisionNumber: number | null
  revisions: VcpPlanRevisionListItem[]
}

export type CreateVcpPlanGroupRequest = {
  name: string
  parentGroupSlug?: string | null
  sortOrder?: number
}

export type PatchVcpPlanGroupRequest = {
  name?: string
  parentGroupSlug?: string | null
  sortOrder?: number
}

export type CreateVcpPlanUnitRequest = {
  label: string
  groupSlug?: string | null
  targetOrgId?: number | null
  locationId?: number | null
  /** Bind to an operating unit within targetOrgId; mutually exclusive with locationId and unattributed. */
  operatingUnitId?: number | null
  /** Practice-scoped unattributed bucket; mutually exclusive with locationId and operatingUnitId. */
  unattributed?: boolean
  model?: VcpPlanUnitModel
  sortOrder?: number
}

export type PatchVcpPlanUnitRequest = {
  label?: string
  groupSlug?: string | null
  targetOrgId?: number | null
  locationId?: number | null
  /** Bind to an operating unit within targetOrgId; mutually exclusive with locationId and unattributed. */
  operatingUnitId?: number | null
  /** Practice-scoped unattributed bucket; mutually exclusive with locationId and operatingUnitId. */
  unattributed?: boolean
  model?: VcpPlanUnitModel
  sortOrder?: number
}

export type CreateVcpPlanFromBreakoutRequest = {
  name: string
  actualsHorizon: VcpActualsHorizon
  /** UTC first-of-month ISO date (`YYYY-MM-01`). Required. */
  startDate: string
  projectionMonths?: 12 | 24 | 36 | 60
}

export type RefreshVcpPlanFromActualsRequest = {
  actualsHorizon: VcpActualsHorizon
}

/** Seeded on every unit created from clinic actuals; refresh updates vals.usedHours only. */
export const VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID = 'max-utilization'

export const VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR = 'var(--forest)'

export type VcpPlanCalendarMonthPoint = ArchimedesSimResult['series'][number] & {
  year: number
  monthOfYear: number
  completed: boolean
  committed?: VcpCommittedOutputs
  engine?: {
    revenue: number
    revPriv: number
    revTpa: number
    haidPriv: number
    haidTpa: number
    newBuyers: number
    buyersPriv: number
    fitsTpa: number
    hoursAvailable?: number | null
  }
}

export type VcpPlanSimResult = Omit<ArchimedesSimResult, 'series'> & {
  series: VcpPlanCalendarMonthPoint[]
}

export type VcpPlanUnitProjection = {
  unitSlug: string
  label: string
  groupSlug: string | null
  /** Active scenario (or base when none selected). */
  sim: VcpPlanSimResult
  /** Site Baseline model only — comparison path for plan lift. */
  baselineSim: VcpPlanSimResult
  /** Top effort-adjusted levers for active inputs (tornado). */
  topLevers: VcpPlanLeverOpportunity[]
}

export type VcpPlanGroupSubtotal = {
  groupSlug: string
  name: string
  cumRev: number
  monthlyNow: number
  annualNow: number
  finalMonthly: number
  finalAnnual: number
  unitCount: number
}

export type VcpPlanMoneyTotal = {
  cumRev: number
  monthlyNow: number
  annualNow: number
  finalMonthly: number
  finalAnnual: number
}

/** Lever opportunity from tornado sensitivity (raw + effort-adjusted). */
export type VcpPlanLeverOpportunity = {
  key: ArchimedesLeverKey
  label: string
  impact: number
  adjusted: number
  diff: number
}

export type VcpPlanProjectResponse = {
  projectionMonths: 12 | 24 | 36 | 60
  /** Tornado % used for lever sensitivity on this projection. */
  tornadoPct: 5 | 10 | 20
  publishedRevisionNumber?: number | null
  draftRevisionNumber?: number | null
  /** Legacy row has no YYYY-MM-01 start; UI should prompt rather than invent one. */
  needsStartMonth?: boolean
  /** Frozen revision does not store tornado; ranking is not part of the scorecard. */
  leverRankingUnavailable?: boolean
  units: VcpPlanUnitProjection[]
  groupSubtotals: VcpPlanGroupSubtotal[]
  /** Rollup of active (effective) unit sims. */
  planTotal: VcpPlanMoneyTotal & { unitCount: number }
  /** Rollup of baseline-only unit sims. */
  planBaseline: VcpPlanMoneyTotal
  /** Plan-wide lever opportunities (summed across sites, by adjusted). */
  planTopLevers: VcpPlanLeverOpportunity[]
}

/** Build scope_key for bound units; null when unbound. */
export function vcpPlanUnitScopeKey(
  targetOrgId: number | null | undefined,
  locationId: number | null | undefined,
  operatingUnitId?: number | null | undefined,
  unattributed?: boolean,
): string | null {
  if (targetOrgId == null) return null
  if (unattributed === true) return `org:${targetOrgId}:unattributed`
  if (locationId != null) return `org:${targetOrgId}:loc:${locationId}`
  if (operatingUnitId != null) return `org:${targetOrgId}:ou:${operatingUnitId}`
  return `org:${targetOrgId}`
}

export function isVcpPlanUnitUnattributed(scopeKey: string | null | undefined): boolean {
  return scopeKey != null && scopeKey.endsWith(':unattributed')
}

/**
 * Persistable active-scenario id for a plan unit model.
 * Calculator UI tabs `base` / `max` / `actuals` are not scenario rows — store null
 * so projection uses `base` (or materialize max into base before save if desired).
 */
export function normalizeVcpPlanActiveScenarioId(
  activeId: string | null | undefined,
): string | null {
  if (activeId == null || activeId === '' || activeId === 'base') return null
  if (activeId === 'max' || activeId === 'actuals') return null
  return activeId
}

/** Effective engine inputs for a unit (base merged with active scenario vals). */
export function effectiveUnitInputs(model: VcpPlanUnitModel): ArchimedesInputs {
  const base = { ...model.base }
  const activeId = normalizeVcpPlanActiveScenarioId(model.activeScenarioId)
  if (activeId == null) return base
  const scn = model.scenarios?.find((s) => s.id === activeId)
  if (scn == null) return base
  return { ...base, ...scn.vals } as ArchimedesInputs
}

/** Goal-state plus that month's authored drivers. Site Baseline never has monthly. */
export function effectiveUnitInputsForMonth(
  model: VcpPlanUnitModel,
  year: number,
  month: number,
): ArchimedesInputs {
  const goal = effectiveUnitInputs(model)
  const activeId = normalizeVcpPlanActiveScenarioId(model.activeScenarioId)
  if (activeId == null) return goal
  const scn = model.scenarios?.find((s) => s.id === activeId)
  const drivers = scn?.monthly?.[monthKey({ year, month })]?.drivers
  if (drivers == null) return goal
  return { ...goal, ...drivers } as ArchimedesInputs
}

/**
 * Location, Unattributed, and unbound (virtual / calculator) units may carry a
 * monthly schedule. Operating-unit and org-only binds may not (A2 / A8).
 */
export function vcpPlanUnitCanAuthorMonthly(unit: {
  locationId?: number | null
  unattributed?: boolean
  operatingUnitId?: number | null
  targetOrgId?: number | null
}): boolean {
  if (unit.operatingUnitId != null) return false
  if (unit.unattributed === true) return true
  if (unit.locationId != null) return true
  if (unit.targetOrgId != null) return false
  return true
}

/** Scenario-scoped demand pin: any authored monthly schedule forces demand-led. */
export function scenarioThroughputSource(
  scenario: ArchimedesScenarioInput | undefined,
  unitDefault?: ArchimedesThroughputSource,
): ArchimedesThroughputSource {
  if (scenario != null && scenario.monthly != null && Object.keys(scenario.monthly).length > 0) {
    return 'demand'
  }
  return scenario?.throughputSource ?? unitDefault ?? 'hours'
}
