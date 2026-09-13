import type { ArchimedesInputs, ArchimedesLeverKey } from '../archimedes/levers.js'
import type {
  ArchimedesScenarioInput,
  ArchimedesSimResult,
  ArchimedesThroughputSource,
} from '../archimedes/types.js'
import type { VcpActualsHorizon } from '../vcp/metrics.js'
import type { VcpPlanKind, VcpPlanStatus } from '../vcp/planStatuses.js'

export type VcpPlanUnitModel = {
  base: ArchimedesInputs
  scenarios?: ArchimedesScenarioInput[]
  /** Which scenario is the chosen goal vector; omit/null = use `base`. */
  activeScenarioId?: string | null
  difficulty?: Partial<Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5>>
  tornadoPct?: 5 | 10 | 20
  throughputSource?: ArchimedesThroughputSource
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
  startDate?: string | null
  endDate?: string | null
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
  startDate?: string | null
  endDate?: string | null
  projectionMonths?: 12 | 24 | 36 | 60
  defaultModel?: VcpPlanUnitModel | null
  notes?: string | null
}

export type SetVcpPlanStatusRequest = {
  status: VcpPlanStatus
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
  projectionMonths?: 12 | 24 | 36 | 60
}

export type RefreshVcpPlanFromActualsRequest = {
  actualsHorizon: VcpActualsHorizon
}

/** Seeded on every unit created from clinic actuals; refresh updates vals.usedHours only. */
export const VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID = 'max-utilization'

export const VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR = 'var(--forest)'

export type VcpPlanUnitProjection = {
  unitSlug: string
  label: string
  groupSlug: string | null
  /** Active scenario (or base when none selected). */
  sim: ArchimedesSimResult
  /** Site Baseline model only — comparison path for plan lift. */
  baselineSim: ArchimedesSimResult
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
