import { In, IsNull, QueryFailedError, type DataSource, type EntityManager } from 'typeorm'
import {
  canTransitionVcpPlanStatus,
  clampViewMonths,
  comparePlanMonths,
  derivePlanEndDate,
  effectiveUnitInputs,
  isCompletedPlanMonth,
  isVcpPlanUnitUnattributed,
  lastCompletedPlanMonth,
  monthKey,
  parseMonthKey,
  normalizeVcpPlanActiveScenarioId,
  planMonthFromStartDate,
  planMonthsFromStart,
  currentPlanMonth,
  startDateFromPlanMonth,
  scenarioThroughputSource,
  vcpPlanUnitCanAuthorMonthly,
  vcpPlanUnitScopeKey,
  VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR,
  VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID,
  type ArchimedesInputs,
  type ArchimedesPulledKey,
  type ArchimedesLeverKey,
  type ArchimedesPlannerBreakoutNode,
  type ArchimedesSimResult,
  type CreateVcpPlanFromBreakoutRequest,
  type CreateVcpPlanGroupRequest,
  type CreateVcpPlanRequest,
  type CreateVcpPlanUnitRequest,
  type PatchVcpPlanGroupRequest,
  type PatchVcpPlanRequest,
  type PatchVcpPlanUnitRequest,
  type RefreshVcpPlanFromActualsRequest,
  type VcpPlanDetailResponse,
  type VcpPlanGroupResponse,
  type VcpPlanGroupSubtotal,
  type VcpPlanKind,
  type VcpPlanLeverOpportunity,
  type VcpPlanListItem,
  type VcpPlanListResponse,
  type VcpPlanMonth,
  type VcpPlanProjectResponse,
  type VcpPlanSimResult,
  type VcpPlanStatus,
  type VcpPlanUnitModel,
  type VcpPlanUnitResponse,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { VcpPlan } from '../../entities/VcpPlan'
import { PLAN_HYDRATION_VERSION } from './vcpPlanHydrationVersion'
import { VcpPlanGroup } from '../../entities/VcpPlanGroup'
import { VcpPlanUnit } from '../../entities/VcpPlanUnit'
import type { Principal } from '../../types/principal'
import { DEFAULT_DIFFICULTY, DEFAULT_INPUTS } from '../archimedes/defaults'
import { resolveThroughputInputs } from '../archimedes/resolveThroughput'
import { computeArchimedesSensitivity } from '../archimedes/sensitivity'
import { simulateArchimedes } from '../archimedes/simulate'
import { resolveOpsScopeOrgIds } from '../operational/resolveOpsScope'
import { resolveAssignedPractices } from '../featureAccess/resolveAssignedPractices'
import { createVcpPlannerBreakoutService } from './vcpPlannerBreakoutService'
import { inScopeLocationIds } from '../authz/resolveNonclinicalScope'
import {
  completedMonthKey,
  queryCompletedMonthOutputs,
  type CompletedMonthActuals,
} from './completedMonthOutputs'
import {
  activeScenarioAuthoredDrivers,
  activeScenarioAuthoredOutputs,
  activeScenarioEndMonth,
  assembleFrozenUnitSeries,
  placeholderCompletedSeries,
  rollupAssembledProject,
  stitchUnitSeries,
} from './vcpPlanAssemble'
import { VcpPlanFrozenMonth } from '../../entities/VcpPlanFrozenMonth'
import { VcpPlanRevision, type VcpPlanWorkingSnapshot } from '../../entities/VcpPlanRevision'
import type { VcpPlanFrozenMonthPayload } from '../../entities/VcpPlanFrozenMonth'
import { dollarsToCents } from './vcpPlanMoney'

/** Per-site sensitivity rows kept for plan rollup / suggested actions. */
const UNIT_TOP_LEVERS = 5
/** Plan-wide lever list shown on Plan Details (must be ≤ unit pool after rollup). */
const PLAN_TOP_LEVERS = 5

export class VcpPlanNotFoundError extends Error {
  constructor() {
    super('Plan not found')
    this.name = 'VcpPlanNotFoundError'
  }
}

export class VcpPlanValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VcpPlanValidationError'
  }
}

export class VcpPlanForbiddenError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VcpPlanForbiddenError'
  }
}

export class VcpPlanConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VcpPlanConflictError'
  }
}

function iso(d: Date): string {
  return d.toISOString()
}

/**
 * Client models never carry pulledKeys. Restore the stored list, unless the
 * resolved binding changed, in which case the old keys describe the old target.
 */
export function modelAfterClientEdit(
  stored: VcpPlanUnitModel,
  incoming: VcpPlanUnitModel | undefined,
  bindingChanged: boolean,
): VcpPlanUnitModel {
  const next = incoming ?? stored
  if (bindingChanged) {
    const { pulledKeys: _dropped, ...rest } = next
    return rest
  }
  if (incoming == null) return stored
  if (stored.pulledKeys == null) {
    const { pulledKeys: _client, ...rest } = incoming
    return rest
  }
  return { ...incoming, pulledKeys: [...stored.pulledKeys] }
}

function emptyModel(): VcpPlanUnitModel {
  return { base: { ...DEFAULT_INPUTS } }
}

/** No clinic history yet. Refresh-from-actuals replaces this when the location is in the breakout. */
function zeroClinicModel(): VcpPlanUnitModel {
  return {
    base: {
      ...DEFAULT_INPUTS,
      availNew: 0,
      availableHours: 0,
      usedHours: 0,
      closeRate: 0,
      atp: 0,
      repurchaseRate: 0,
      declineRate: 0,
      activeDatabase: 0,
      tpaEnabled: false,
      tpaNew: 0,
      tpaCloseRate: 0,
      tpaFitFee: 0,
      tpaAddlRevenue: 0,
      tpaTimeHelped: 0,
    },
  }
}

function requireStartDate(value: string | null | undefined): string {
  if (value == null || value.length === 0) {
    throw new VcpPlanValidationError(
      'startDate is required and must be the first day of a calendar month (YYYY-MM-01)',
    )
  }
  if (planMonthFromStartDate(value) == null) {
    throw new VcpPlanValidationError(
      'startDate must be the first day of a calendar month (YYYY-MM-01)',
    )
  }
  return value
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T/
const CALENDAR_DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * A usable `YYYY-MM-01`. A stored first-of-month passes through. A `Date` or
 * UTC ISO instant uses that instant's UTC calendar month, so a driver midnight
 * of `2026-01-01T00:00:00.000Z` stays January. A last-of-month calendar string
 * is the one-day-back local formatting of that midnight, so `2025-12-31`
 * becomes `2026-01-01`. Any other calendar day keeps its month. Null and blank
 * use the current Central month.
 */
export function canonicalPlanStartDate(value: unknown, asOf: Date = new Date()): string {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (planMonthFromStartDate(trimmed) != null) return trimmed
    if (ISO_INSTANT.test(trimmed)) {
      const instant = new Date(trimmed)
      if (!Number.isNaN(instant.getTime())) return startFromUtcDate(instant)
    }
    const day = CALENDAR_DAY.exec(trimmed)
    if (day != null) {
      const year = Number(day[1])
      const month = Number(day[2])
      const date = Number(day[3])
      if (month >= 1 && month <= 12 && date >= 1 && date <= 31) {
        return startFromCalendarDay(year, month, date)
      }
    }
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return startFromUtcDate(value)
  }
  return startDateFromPlanMonth(currentPlanMonth(asOf))
}

function firstOfMonth(year: number, month: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-01`
}

function startFromUtcDate(value: Date): string {
  return firstOfMonth(value.getUTCFullYear(), value.getUTCMonth() + 1)
}

function startFromCalendarDay(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  if (day === last) {
    const next = new Date(Date.UTC(year, month - 1, day + 1))
    return firstOfMonth(next.getUTCFullYear(), next.getUTCMonth() + 1)
  }
  return firstOfMonth(year, month)
}

function modelHasMonthlySchedule(model: VcpPlanUnitModel): boolean {
  return (model.scenarios ?? []).some((s) => s.monthly != null && Object.keys(s.monthly).length > 0)
}

function completedMonthlySlice(model: VcpPlanUnitModel): string {
  const out: Record<string, unknown> = {}
  for (const s of model.scenarios ?? []) {
    for (const [k, v] of Object.entries(s.monthly ?? {})) {
      const m = parseMonthKey(k)
      if (m != null && isCompletedPlanMonth(m)) out[`${s.id}:${k}`] = v
    }
  }
  return JSON.stringify(out)
}

function assertCompletedMonthsFrozen(
  planStatus: VcpPlanStatus,
  prev: VcpPlanUnitModel | null,
  next: VcpPlanUnitModel,
): void {
  if (planStatus !== 'active' && planStatus !== 'closed') return
  const nextSlice = completedMonthlySlice(next)
  const prevSlice = prev != null ? completedMonthlySlice(prev) : '{}'
  if (nextSlice !== prevSlice) {
    throw new VcpPlanConflictError('Completed months cannot be changed after a plan is activated')
  }
}

function assertMonthlyAllowed(
  model: VcpPlanUnitModel,
  bind: {
    locationId: number | null
    unattributed: boolean
    operatingUnitId: number | null
    targetOrgId?: number | null
  },
): void {
  if (!modelHasMonthlySchedule(model)) return
  if (
    !vcpPlanUnitCanAuthorMonthly({
      locationId: bind.locationId,
      unattributed: bind.unattributed,
      operatingUnitId: bind.operatingUnitId,
      targetOrgId: bind.targetOrgId,
    })
  ) {
    throw new VcpPlanValidationError(
      'Monthly schedules are only allowed on location, Unattributed, and unbound units',
    )
  }
}

function unitCanStitchActuals(u: {
  locationId: number | null
  unattributed: boolean
  operatingUnitId: number | null
  targetOrgId: number | null
}): boolean {
  return (
    u.locationId != null || u.unattributed || u.operatingUnitId != null || u.targetOrgId != null
  )
}

function assertEndMonthNotRetroactive(model: VcpPlanUnitModel, asOf: Date = new Date()): void {
  const now = currentPlanMonth(asOf)
  for (const s of model.scenarios ?? []) {
    if (s.endMonth != null && comparePlanMonths(s.endMonth, now) < 0) {
      throw new VcpPlanConflictError(
        'A revision cannot set last operating month earlier than the current month',
      )
    }
  }
}

function labelSimSeries(sim: ArchimedesSimResult, start: VcpPlanMonth): VcpPlanSimResult {
  const months = planMonthsFromStart(start, sim.series.length)
  return {
    ...sim,
    series: sim.series.map((pt, i) => {
      const cal = months[i]!
      return {
        ...pt,
        year: cal.year,
        monthOfYear: cal.month,
        completed: isCompletedPlanMonth(cal),
      }
    }),
  }
}

export { effectiveUnitInputs } from '@quiver/types'

/** Prefer an explicit unit tornado % when all units agree; else default 10. */
export function resolvePlanTornadoPct(unitTornados: Array<5 | 10 | 20 | undefined>): 5 | 10 | 20 {
  const set = new Set(unitTornados.filter((t): t is 5 | 10 | 20 => t != null))
  if (set.size === 1) return [...set][0]!
  return 10
}

/** Sum per-lever opportunity across units; rank by effort-adjusted impact. */
export function rollupPlanTopLevers(
  units: Array<{ topLevers: VcpPlanLeverOpportunity[] }>,
): VcpPlanLeverOpportunity[] {
  const byKey = new Map<
    ArchimedesLeverKey,
    { label: string; impact: number; adjusted: number; diffSum: number; n: number }
  >()
  for (const u of units) {
    for (const lever of u.topLevers) {
      const acc = byKey.get(lever.key) ?? {
        label: lever.label,
        impact: 0,
        adjusted: 0,
        diffSum: 0,
        n: 0,
      }
      acc.impact += lever.impact
      acc.adjusted += lever.adjusted
      acc.diffSum += lever.diff
      acc.n += 1
      byKey.set(lever.key, acc)
    }
  }
  return [...byKey.entries()]
    .map(([key, acc]) => ({
      key,
      label: acc.label,
      impact: acc.impact,
      adjusted: acc.adjusted,
      diff: Math.max(1, Math.round(acc.diffSum / Math.max(1, acc.n))) as 1 | 2 | 3 | 4 | 5,
    }))
    .filter((r) => r.adjusted > 0)
    .sort((a, b) => b.adjusted - a.adjusted)
    .slice(0, PLAN_TOP_LEVERS)
}

type MoneyAcc = {
  name: string
  cumRev: number
  monthlyNow: number
  annualNow: number
  finalMonthly: number
  finalAnnual: number
  unitCount: number
}

/** Walk groupSlug → parents (inclusive). Exported for tests. */
export function ancestorGroupSlugs(
  groupSlug: string | null,
  parentBySlug: ReadonlyMap<string, string | null>,
): string[] {
  if (groupSlug == null) return []
  const out: string[] = []
  const seen = new Set<string>()
  let cur: string | null = groupSlug
  while (cur != null) {
    if (seen.has(cur)) break
    seen.add(cur)
    out.push(cur)
    cur = parentBySlug.get(cur) ?? null
  }
  return out
}

/** Additive group subtotals including ancestor rollup. Exported for tests. */
export function accumulateGroupSubtotals(
  units: Array<{
    groupSlug: string | null
    cumRev: number
    monthlyNow: number
    annualNow: number
    finalMonthly: number
    finalAnnual: number
  }>,
  groups: Array<{ slug: string; name: string; parentGroupSlug: string | null }>,
): VcpPlanGroupSubtotal[] {
  const parentBySlug = new Map(groups.map((g) => [g.slug, g.parentGroupSlug]))
  const nameBySlug = new Map(groups.map((g) => [g.slug, g.name]))
  const groupAcc = new Map<string, MoneyAcc>()

  for (const u of units) {
    for (const slug of ancestorGroupSlugs(u.groupSlug, parentBySlug)) {
      const acc = groupAcc.get(slug) ?? {
        name: nameBySlug.get(slug) ?? slug,
        cumRev: 0,
        monthlyNow: 0,
        annualNow: 0,
        finalMonthly: 0,
        finalAnnual: 0,
        unitCount: 0,
      }
      acc.cumRev += u.cumRev
      acc.monthlyNow += u.monthlyNow
      acc.annualNow += u.annualNow
      acc.finalMonthly += u.finalMonthly
      acc.finalAnnual += u.finalAnnual
      acc.unitCount += 1
      groupAcc.set(slug, acc)
    }
  }

  return [...groupAcc.entries()].map(([groupSlug, acc]) => ({
    groupSlug,
    name: acc.name,
    cumRev: acc.cumRev,
    monthlyNow: acc.monthlyNow,
    annualNow: acc.annualNow,
    finalMonthly: acc.finalMonthly,
    finalAnnual: acc.finalAnnual,
    unitCount: acc.unitCount,
  }))
}

/** Active descendant group ids under `rootId`, not including `rootId`. */
function descendantGroupIds(
  rootId: number,
  groups: ReadonlyArray<{ id: number; parentGroupId: number | null }>,
): number[] {
  const childrenByParent = new Map<number, number[]>()
  for (const group of groups) {
    if (group.parentGroupId == null) continue
    const list = childrenByParent.get(group.parentGroupId) ?? []
    list.push(group.id)
    childrenByParent.set(group.parentGroupId, list)
  }
  const out: number[] = []
  const stack = [...(childrenByParent.get(rootId) ?? [])]
  const seen = new Set<number>()
  while (stack.length > 0) {
    const id = stack.pop()
    if (id == null || seen.has(id)) continue
    seen.add(id)
    out.push(id)
    const children = childrenByParent.get(id)
    if (children != null) stack.push(...children)
  }
  return out
}

export class VcpPlanService {
  constructor(private readonly dataSource: DataSource) {}

  async list(ownerOrgId: number, status?: VcpPlanStatus): Promise<VcpPlanListResponse> {
    const qb = this.dataSource
      .getRepository(VcpPlan)
      .createQueryBuilder('p')
      .where('p.org_id = :ownerOrgId', { ownerOrgId })
      .andWhere('p.deactivated_at IS NULL')
      .orderBy('p.updated_at', 'DESC')

    if (status != null) {
      qb.andWhere('p.status = :status', { status })
    }

    const plans = await qb.getMany()
    const planIds = plans.map((p) => p.id)
    const unitCounts = new Map<number, number>()
    const groupCounts = new Map<number, number>()

    if (planIds.length > 0) {
      const unitRows: Array<{ planId: number; cnt: string }> = await this.dataSource
        .getRepository(VcpPlanUnit)
        .createQueryBuilder('u')
        .select('u.plan_id', 'planId')
        .addSelect('COUNT(*)', 'cnt')
        .where('u.plan_id IN (:...planIds)', { planIds })
        .andWhere('u.deactivated_at IS NULL')
        .groupBy('u.plan_id')
        .getRawMany()
      for (const row of unitRows) {
        unitCounts.set(Number(row.planId), Number(row.cnt))
      }

      const groupRows: Array<{ planId: number; cnt: string }> = await this.dataSource
        .getRepository(VcpPlanGroup)
        .createQueryBuilder('g')
        .select('g.plan_id', 'planId')
        .addSelect('COUNT(*)', 'cnt')
        .where('g.plan_id IN (:...planIds)', { planIds })
        .andWhere('g.deactivated_at IS NULL')
        .groupBy('g.plan_id')
        .getRawMany()
      for (const row of groupRows) {
        groupCounts.set(Number(row.planId), Number(row.cnt))
      }
    }

    return {
      plans: plans.map(
        (p): VcpPlanListItem => ({
          slug: p.slug,
          name: p.name,
          status: p.status,
          kind: p.kind,
          startDate: p.startDate,
          endDate: p.endDate,
          projectionMonths: p.projectionMonths,
          unitCount: unitCounts.get(p.id) ?? 0,
          groupCount: groupCounts.get(p.id) ?? 0,
          createdAt: iso(p.createdAt),
          updatedAt: iso(p.updatedAt),
        }),
      ),
    }
  }

  async getDetail(ownerOrgId: number, planSlug: string): Promise<VcpPlanDetailResponse> {
    return this.loadDetail(ownerOrgId, planSlug, true)
  }

  private async loadDetail(
    ownerOrgId: number,
    planSlug: string,
    persistStart: boolean,
    em?: EntityManager,
  ): Promise<VcpPlanDetailResponse> {
    const db = em ?? this.dataSource
    const plan = await this.requirePlan(ownerOrgId, planSlug, em)
    if (persistStart) await this.ensureCanonicalStartDate(plan)
    const startDate = canonicalPlanStartDate(plan.startDate)
    const endDate =
      plan.startDate === startDate && plan.endDate != null
        ? plan.endDate
        : derivePlanEndDate(startDate, plan.projectionMonths)
    const [groups, units] = await Promise.all([
      db.getRepository(VcpPlanGroup).find({
        where: { planId: plan.id, deactivatedAt: IsNull() },
        order: { sortOrder: 'ASC', id: 'ASC' },
      }),
      db.getRepository(VcpPlanUnit).find({
        where: { planId: plan.id, deactivatedAt: IsNull() },
        order: { sortOrder: 'ASC', id: 'ASC' },
      }),
    ])

    const groupById = new Map(groups.map((g) => [g.id, g]))
    const orgIds = [
      ...new Set(units.map((u) => u.targetOrgId).filter((id): id is number => id != null)),
    ]
    const locationIds = [
      ...new Set(units.map((u) => u.locationId).filter((id): id is number => id != null)),
    ]
    const operatingUnitIds = [
      ...new Set(units.map((u) => u.operatingUnitId).filter((id): id is number => id != null)),
    ]
    const orgs =
      orgIds.length > 0
        ? await db.getRepository(Org).find({
            where: { id: In(orgIds) },
            select: ['id', 'slug', 'name'],
          })
        : []
    const locations =
      locationIds.length > 0
        ? await db.getRepository(Location).find({
            where: { id: In(locationIds) },
            select: ['id', 'slug', 'name'],
          })
        : []
    const operatingUnits =
      operatingUnitIds.length > 0
        ? await db.getRepository(OperatingUnit).find({
            where: { id: In(operatingUnitIds) },
            select: ['id', 'slug', 'name'],
          })
        : []
    const orgById = new Map(orgs.map((o) => [o.id, o]))
    const locById = new Map(locations.map((l) => [l.id, l]))
    const ouById = new Map(operatingUnits.map((ou) => [ou.id, ou]))

    return {
      slug: plan.slug,
      name: plan.name,
      status: plan.status,
      kind: plan.kind,
      startDate,
      endDate,
      projectionMonths: plan.projectionMonths,
      publishedRevisionNumber: plan.publishedRevisionNumber ?? null,
      draftRevisionNumber: await this.draftRevisionNumber(plan.id, em),
      defaultModel: plan.defaultModel,
      notes: plan.notes,
      groups: groups.map((g): VcpPlanGroupResponse => {
        const parent = g.parentGroupId != null ? groupById.get(g.parentGroupId) : null
        return {
          slug: g.slug,
          name: g.name,
          parentGroupSlug: parent?.slug ?? null,
          sortOrder: g.sortOrder,
          createdAt: iso(g.createdAt),
          updatedAt: iso(g.updatedAt),
        }
      }),
      units: units.map((u): VcpPlanUnitResponse => {
        const group = u.groupId != null ? groupById.get(u.groupId) : null
        const org = u.targetOrgId != null ? orgById.get(u.targetOrgId) : null
        const loc = u.locationId != null ? locById.get(u.locationId) : null
        const ou = u.operatingUnitId != null ? ouById.get(u.operatingUnitId) : null
        return {
          slug: u.slug,
          label: u.label,
          groupSlug: group?.slug ?? null,
          targetOrgId: u.targetOrgId,
          targetOrgSlug: org?.slug ?? null,
          targetOrgName: org?.name ?? null,
          locationId: u.locationId,
          locationSlug: loc?.slug ?? null,
          locationName: loc?.name ?? null,
          operatingUnitId: u.operatingUnitId,
          operatingUnitSlug: ou?.slug ?? null,
          operatingUnitName: ou?.name ?? null,
          unattributed: isVcpPlanUnitUnattributed(u.scopeKey),
          scopeKey: u.scopeKey,
          model: u.model,
          sortOrder: u.sortOrder,
          createdAt: iso(u.createdAt),
          updatedAt: iso(u.updatedAt),
        }
      }),
      createdAt: iso(plan.createdAt),
      updatedAt: iso(plan.updatedAt),
    }
  }

  async create(ownerOrgId: number, body: CreateVcpPlanRequest): Promise<VcpPlanDetailResponse> {
    const name = body.name.trim()
    if (name.length === 0) {
      throw new VcpPlanValidationError('name is required')
    }
    const kind: VcpPlanKind = body.kind ?? 'calculator'
    const projectionMonths = body.projectionMonths ?? 36
    const startDate = requireStartDate(body.startDate)
    const endDate = derivePlanEndDate(startDate, projectionMonths)
    // Seed copy-on-create defaults from explicit defaultModel or the initial unit model.
    const defaultModel =
      body.defaultModel !== undefined ? body.defaultModel : (body.initialUnit?.model ?? null)
    if (defaultModel != null) {
      assertMonthlyAllowed(defaultModel, {
        locationId: null,
        unattributed: false,
        operatingUnitId: null,
        targetOrgId: null,
      })
    }
    if (body.initialUnit?.model != null && body.initialUnit.model !== defaultModel) {
      assertMonthlyAllowed(body.initialUnit.model, {
        locationId: null,
        unattributed: false,
        operatingUnitId: null,
        targetOrgId: null,
      })
    }

    const plan = await this.dataSource.transaction(async (em) => {
      const row = em.create(VcpPlan, {
        orgId: ownerOrgId,
        name,
        status: 'draft',
        kind,
        startDate,
        endDate,
        projectionMonths,
        defaultModel,
        notes: body.notes ?? null,
        hydrationVersion: PLAN_HYDRATION_VERSION,
      })
      await em.save(row)

      if (body.initialUnit != null) {
        const label = body.initialUnit.label.trim()
        if (label.length === 0) {
          throw new VcpPlanValidationError('initialUnit.label is required')
        }
        const model = body.initialUnit.model ?? defaultModel ?? emptyModel()
        const unit = em.create(VcpPlanUnit, {
          planId: row.id,
          groupId: null,
          label,
          targetOrgId: null,
          locationId: null,
          operatingUnitId: null,
          scopeKey: null,
          model,
          sortOrder: 0,
        })
        await em.save(unit)
      }
      return row
    })

    return this.getDetail(ownerOrgId, plan.slug)
  }

  async patch(
    ownerOrgId: number,
    planSlug: string,
    body: PatchVcpPlanRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    if (
      body.startDate !== undefined ||
      body.projectionMonths !== undefined ||
      body.defaultModel !== undefined
    ) {
      await this.assertWorkingWritable(plan, body.defaultModel !== undefined ? 'model' : 'horizon')
    }
    if (body.name != null) {
      const name = body.name.trim()
      if (name.length === 0) throw new VcpPlanValidationError('name cannot be empty')
      plan.name = name
    }
    if (body.startDate !== undefined) plan.startDate = requireStartDate(body.startDate)
    if (body.projectionMonths != null) plan.projectionMonths = body.projectionMonths
    if (plan.startDate != null) {
      plan.endDate = derivePlanEndDate(plan.startDate, plan.projectionMonths)
    }
    if (body.defaultModel !== undefined) plan.defaultModel = body.defaultModel
    if (body.notes !== undefined) plan.notes = body.notes
    await this.dataSource.getRepository(VcpPlan).save(plan)
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async setStatus(
    ownerOrgId: number,
    planSlug: string,
    status: VcpPlanStatus,
  ): Promise<{
    planId: number
    fromStatus: VcpPlanStatus
    revisionNumber: number | null
    detail: VcpPlanDetailResponse
  }> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const fromStatus = plan.status
    if (!canTransitionVcpPlanStatus(fromStatus, status)) {
      throw new VcpPlanValidationError(
        `Cannot transition plan status from ${fromStatus} to ${status}`,
      )
    }
    if (status === 'active') {
      if (plan.startDate == null || planMonthFromStartDate(plan.startDate) == null) {
        throw new VcpPlanValidationError('A start month is required before activating a plan')
      }
    }
    if (status === 'active' && plan.publishedRevisionNumber == null) {
      const projected = await this.project(ownerOrgId, plan.slug, undefined, { stitch: 'force' })
      await this.dataSource.transaction(async (em) => {
        await this.lockPlanRow(em, plan.id)
        await this.writeFrozenSeries(em, plan, 1, projected)
        plan.status = 'active'
        plan.publishedRevisionNumber = 1
        plan.updatedAt = new Date()
        await em.save(plan)
      })
    } else {
      plan.status = status
      await this.dataSource.getRepository(VcpPlan).save(plan)
    }
    return {
      planId: plan.id,
      fromStatus,
      revisionNumber: plan.publishedRevisionNumber,
      detail: await this.getDetail(ownerOrgId, plan.slug),
    }
  }

  async softDelete(ownerOrgId: number, planSlug: string): Promise<void> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const now = new Date()
    await this.dataSource.transaction(async (em) => {
      plan.deactivatedAt = now
      await em.save(plan)
      await em
        .getRepository(VcpPlanGroup)
        .createQueryBuilder()
        .update()
        .set({ deactivatedAt: now })
        .where('plan_id = :planId', { planId: plan.id })
        .andWhere('deactivated_at IS NULL')
        .execute()
      await em
        .getRepository(VcpPlanUnit)
        .createQueryBuilder()
        .update()
        .set({ deactivatedAt: now, scopeKey: null })
        .where('plan_id = :planId', { planId: plan.id })
        .andWhere('deactivated_at IS NULL')
        .execute()
    })
  }

  async createGroup(
    ownerOrgId: number,
    planSlug: string,
    body: CreateVcpPlanGroupRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    await this.assertWorkingWritable(plan, 'structure')
    const name = body.name.trim()
    if (name.length === 0) throw new VcpPlanValidationError('name is required')

    let parentGroupId: number | null = null
    if (body.parentGroupSlug != null && body.parentGroupSlug !== '') {
      const parent = await this.requireGroup(plan.id, body.parentGroupSlug)
      parentGroupId = parent.id
    }

    const group = this.dataSource.getRepository(VcpPlanGroup).create({
      planId: plan.id,
      parentGroupId,
      name,
      sortOrder: body.sortOrder ?? 0,
    })
    await this.dataSource.getRepository(VcpPlanGroup).save(group)
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async patchGroup(
    ownerOrgId: number,
    planSlug: string,
    groupSlug: string,
    body: PatchVcpPlanGroupRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    await this.assertWorkingWritable(plan, 'structure')
    const group = await this.requireGroup(plan.id, groupSlug)

    if (body.name != null) {
      const name = body.name.trim()
      if (name.length === 0) throw new VcpPlanValidationError('name cannot be empty')
      group.name = name
    }
    if (body.sortOrder != null) group.sortOrder = body.sortOrder
    if (body.parentGroupSlug !== undefined) {
      if (body.parentGroupSlug == null || body.parentGroupSlug === '') {
        group.parentGroupId = null
      } else {
        if (body.parentGroupSlug === group.slug) {
          throw new VcpPlanValidationError('Group cannot be its own parent')
        }
        const parent = await this.requireGroup(plan.id, body.parentGroupSlug)
        if (await this.isDescendantGroup(plan.id, group.id, parent.id)) {
          throw new VcpPlanValidationError('Cannot reparent a group under its descendant')
        }
        group.parentGroupId = parent.id
      }
    }
    await this.dataSource.getRepository(VcpPlanGroup).save(group)
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async deleteGroup(
    ownerOrgId: number,
    planSlug: string,
    groupSlug: string,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    await this.assertWorkingWritable(plan, 'structure')
    const group = await this.requireGroup(plan.id, groupSlug)
    const now = new Date()

    await this.dataSource.transaction(async (em) => {
      const groups = await em.getRepository(VcpPlanGroup).find({
        where: { planId: plan.id, deactivatedAt: IsNull() },
      })
      const removeIds = new Set<number>([group.id, ...descendantGroupIds(group.id, groups)])
      for (const row of groups) {
        if (!removeIds.has(row.id)) continue
        row.deactivatedAt = now
        await em.save(row)
      }
      const units = await em.getRepository(VcpPlanUnit).find({
        where: { planId: plan.id, deactivatedAt: IsNull() },
      })
      for (const unit of units) {
        if (unit.groupId == null || !removeIds.has(unit.groupId)) continue
        unit.deactivatedAt = now
        unit.scopeKey = null
        await em.save(unit)
      }
      plan.updatedAt = now
      await em.save(plan)
    })

    return this.getDetail(ownerOrgId, plan.slug)
  }

  async createUnit(
    principal: Principal,
    planSlug: string,
    body: CreateVcpPlanUnitRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(principal.effectiveOrgId, planSlug)
    await this.assertWorkingWritable(plan, 'structure')
    const label = body.label.trim()
    if (label.length === 0) throw new VcpPlanValidationError('label is required')

    const binding = await this.resolveBinding(principal, {
      targetOrgId: body.targetOrgId,
      locationId: body.locationId,
      operatingUnitId: body.operatingUnitId,
      unattributed: body.unattributed,
    })

    let groupId: number | null = null
    if (body.groupSlug != null && body.groupSlug !== '') {
      const group = await this.requireGroup(plan.id, body.groupSlug)
      groupId = group.id
    }

    const model =
      body.model ??
      plan.defaultModel ??
      (plan.kind === 'planner' ? zeroClinicModel() : emptyModel())
    assertCompletedMonthsFrozen(plan.status, null, model)
    assertMonthlyAllowed(model, {
      locationId: binding.locationId,
      unattributed: isVcpPlanUnitUnattributed(binding.scopeKey),
      operatingUnitId: binding.operatingUnitId,
      targetOrgId: binding.targetOrgId,
    })
    if (plan.status === 'active') assertEndMonthNotRetroactive(model)
    try {
      await this.dataSource.transaction(async (em) => {
        await this.lockPlanRow(em, plan.id)
        await this.assertScopeKeyAvailable(plan.id, binding.scopeKey, undefined, em)
        const unit = em.create(VcpPlanUnit, {
          planId: plan.id,
          groupId,
          label,
          targetOrgId: binding.targetOrgId,
          locationId: binding.locationId,
          operatingUnitId: binding.operatingUnitId,
          scopeKey: binding.scopeKey,
          model,
          sortOrder: body.sortOrder ?? 0,
        })
        await em.save(unit)
      })
    } catch (err) {
      this.rethrowScopeKeyConflict(err)
    }
    return this.getDetail(principal.effectiveOrgId, plan.slug)
  }

  async patchUnit(
    principal: Principal,
    planSlug: string,
    unitSlug: string,
    body: PatchVcpPlanUnitRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(principal.effectiveOrgId, planSlug)
    await this.assertWorkingWritable(plan, body.model != null ? 'model' : 'structure')
    const unit = await this.requireUnit(plan.id, unitSlug)

    if (body.label != null) {
      const label = body.label.trim()
      if (label.length === 0) throw new VcpPlanValidationError('label cannot be empty')
      unit.label = label
    }
    if (body.sortOrder != null) unit.sortOrder = body.sortOrder

    const touchesBinding =
      body.targetOrgId !== undefined ||
      body.locationId !== undefined ||
      body.operatingUnitId !== undefined ||
      body.unattributed !== undefined
    const resolved = touchesBinding
      ? await this.resolveBinding(principal, {
          targetOrgId: body.targetOrgId !== undefined ? body.targetOrgId : unit.targetOrgId,
          locationId:
            body.unattributed === true
              ? null
              : body.locationId !== undefined
                ? body.locationId
                : unit.locationId,
          operatingUnitId:
            body.unattributed === true
              ? null
              : body.operatingUnitId !== undefined
                ? body.operatingUnitId
                : unit.operatingUnitId,
          unattributed:
            body.unattributed !== undefined
              ? body.unattributed
              : isVcpPlanUnitUnattributed(unit.scopeKey),
        })
      : null
    const bindingChanged =
      resolved != null &&
      (resolved.targetOrgId !== unit.targetOrgId ||
        resolved.locationId !== unit.locationId ||
        resolved.operatingUnitId !== unit.operatingUnitId ||
        resolved.scopeKey !== unit.scopeKey)

    if (body.model != null) {
      assertCompletedMonthsFrozen(plan.status, unit.model, body.model)
      assertMonthlyAllowed(body.model, {
        locationId: resolved != null ? resolved.locationId : unit.locationId,
        unattributed:
          resolved != null
            ? isVcpPlanUnitUnattributed(resolved.scopeKey)
            : isVcpPlanUnitUnattributed(unit.scopeKey),
        operatingUnitId: resolved != null ? resolved.operatingUnitId : unit.operatingUnitId,
        targetOrgId: resolved != null ? resolved.targetOrgId : unit.targetOrgId,
      })
      if (plan.status === 'active') assertEndMonthNotRetroactive(body.model)
    }
    if (body.model != null || bindingChanged) {
      unit.model = modelAfterClientEdit(unit.model, body.model, bindingChanged)
    }

    if (body.groupSlug !== undefined) {
      if (body.groupSlug == null || body.groupSlug === '') {
        unit.groupId = null
      } else {
        const group = await this.requireGroup(plan.id, body.groupSlug)
        unit.groupId = group.id
      }
    }

    if (resolved != null) {
      try {
        await this.dataSource.transaction(async (em) => {
          await this.lockPlanRow(em, plan.id)
          if (resolved.scopeKey !== unit.scopeKey) {
            await this.assertScopeKeyAvailable(plan.id, resolved.scopeKey, unit.id, em)
          }
          unit.targetOrgId = resolved.targetOrgId
          unit.locationId = resolved.locationId
          unit.operatingUnitId = resolved.operatingUnitId
          unit.scopeKey = resolved.scopeKey
          await em.save(unit)
        })
      } catch (err) {
        this.rethrowScopeKeyConflict(err)
      }
    } else {
      await this.dataSource.getRepository(VcpPlanUnit).save(unit)
    }

    return this.getDetail(principal.effectiveOrgId, plan.slug)
  }

  async deleteUnit(
    ownerOrgId: number,
    planSlug: string,
    unitSlug: string,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    await this.assertWorkingWritable(plan, 'structure')
    const unit = await this.requireUnit(plan.id, unitSlug)
    const now = new Date()
    await this.dataSource.transaction(async (em) => {
      unit.deactivatedAt = now
      unit.scopeKey = null
      await em.save(unit)
      plan.updatedAt = now
      await em.save(plan)
    })
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async project(
    ownerOrgId: number,
    planSlug: string,
    monthsOverride?: 12 | 24 | 36 | 60,
    opts?: { stitch?: 'auto' | 'force' | 'off'; em?: EntityManager },
  ): Promise<VcpPlanProjectResponse> {
    const detail = await this.loadDetail(ownerOrgId, planSlug, false, opts?.em)
    const months = clampViewMonths(detail.projectionMonths, monthsOverride)
    const start = planMonthFromStartDate(detail.startDate ?? '')
    if (start == null) {
      throw new VcpPlanValidationError('startDate must be the first day of a calendar month')
    }
    const tornadoPct = resolvePlanTornadoPct(detail.units.map((u) => u.model.tornadoPct))
    const calendarMonths = planMonthsFromStart(start, months)
    const lastCompleted = lastCompletedPlanMonth()
    const completedMonths = calendarMonths.filter((m) => isCompletedPlanMonth(m))
    const forwardMonths = calendarMonths.filter((m) => !isCompletedPlanMonth(m))
    const stitchMode = opts?.stitch ?? 'auto'
    const preActive =
      detail.status === 'draft' || detail.status === 'in_review' || detail.status === 'approved'
    const anyStitchable = detail.units.some((u) => unitCanStitchActuals(u))
    const shouldStitch =
      stitchMode === 'force'
        ? anyStitchable
        : stitchMode === 'off'
          ? false
          : detail.kind === 'planner' && preActive && anyStitchable

    let actuals: CompletedMonthActuals | undefined
    if (shouldStitch && comparePlanMonths(lastCompleted, start) >= 0) {
      const orgIds = [
        ...new Set(detail.units.map((u) => u.targetOrgId).filter((id): id is number => id != null)),
      ]
      actuals = await queryCompletedMonthOutputs(this.dataSource, {
        orgIds,
        start,
        lastCompleted,
        units: detail.units.map((u) => ({
          unitSlug: u.slug,
          targetOrgId: u.targetOrgId,
          locationId: u.locationId,
          operatingUnitId: u.operatingUnitId,
          unattributed: u.unattributed,
          scopeKey: u.scopeKey,
        })),
      })
    }

    const units = detail.units.map((u) => {
      const baselineThroughput = u.model.throughputSource ?? 'hours'
      const activeInputs = effectiveUnitInputs(u.model)
      const activeId = normalizeVcpPlanActiveScenarioId(u.model.activeScenarioId)
      const activeScn =
        activeId != null ? u.model.scenarios?.find((s) => s.id === activeId) : undefined
      const activeThroughput = scenarioThroughputSource(activeScn, u.model.throughputSource)
      const stitchThisUnit = shouldStitch && unitCanStitchActuals(u) && completedMonths.length > 0

      const seedDb = actuals?.dbSeedByUnit.get(u.slug)
      const hasForward = forwardMonths.length > 0
      const forwardHorizon = stitchThisUnit ? forwardMonths.length : months
      const forwardStart = stitchThisUnit ? (forwardMonths[0] ?? start) : start
      const simHorizon = hasForward && stitchThisUnit ? forwardHorizon : hasForward ? months : 1
      const simStart = hasForward && stitchThisUnit ? forwardStart : start
      const forwardDrivers = planMonthsFromStart(simStart, simHorizon).map(
        (m) => activeScn?.monthly?.[monthKey(m)]?.drivers,
      )

      const baselineResolved = resolveThroughputInputs(
        {
          ...u.model.base,
          ...(stitchThisUnit && seedDb != null ? { activeDatabase: seedDb } : {}),
        },
        Math.max(simHorizon, 1),
        baselineThroughput,
      )
      const baselineForward = simulateArchimedes(baselineResolved, Math.max(simHorizon, 1))
      const activeResolved = resolveThroughputInputs(
        {
          ...activeInputs,
          ...(stitchThisUnit && seedDb != null ? { activeDatabase: seedDb } : {}),
        },
        Math.max(simHorizon, 1),
        activeThroughput,
      )
      const simForward = simulateArchimedes(
        activeResolved,
        Math.max(simHorizon, 1),
        hasForward ? forwardDrivers : undefined,
      )

      const dbByMonth = new Map<string, number>()
      if (actuals != null) {
        for (const m of completedMonths) {
          const v = actuals.dbByUnitMonth.get(completedMonthKey(u.slug, m))
          if (v != null) dbByMonth.set(monthKey(m), v)
        }
      }

      const labeledSim = stitchThisUnit
        ? {
            ...labelSimSeries(simForward, hasForward ? forwardStart : start),
            series: [
              ...placeholderCompletedSeries(completedMonths, dbByMonth),
              ...(hasForward ? labelSimSeries(simForward, forwardStart).series : []),
            ],
          }
        : labelSimSeries(simForward, start)
      const labeledBase = stitchThisUnit
        ? {
            ...labelSimSeries(baselineForward, hasForward ? forwardStart : start),
            series: [
              ...placeholderCompletedSeries(completedMonths, dbByMonth),
              ...(hasForward ? labelSimSeries(baselineForward, forwardStart).series : []),
            ],
          }
        : labelSimSeries(baselineForward, start)

      const difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
        ...DEFAULT_DIFFICULTY,
        ...u.model.difficulty,
      }
      const sensitivity = computeArchimedesSensitivity(
        { ...activeResolved, usedHours: 0 },
        months,
        tornadoPct,
        difficulty,
      )
      const topLevers: VcpPlanLeverOpportunity[] = sensitivity.adjusted
        .filter((r) => r.adjusted > 0)
        .slice(0, UNIT_TOP_LEVERS)
        .map((r) => ({
          key: r.key,
          label: r.label,
          impact: r.impact,
          adjusted: r.adjusted,
          diff: r.diff,
        }))

      const hoursFallback = u.unattributed ? null : u.model.base.availableHours
      const stitched = stitchUnitSeries({
        unitSlug: u.slug,
        sim: labeledSim,
        baselineSim: labeledBase,
        actuals: stitchThisUnit ? actuals : undefined,
        authoredOutputs: activeScenarioAuthoredOutputs(u.model),
        endMonth: activeScenarioEndMonth(u.model),
        hoursFallback,
        excludeAfterEnd: true,
      })

      return {
        unitSlug: u.slug,
        label: u.label,
        groupSlug: u.groupSlug,
        sim: stitched.sim,
        baselineSim: stitched.baselineSim,
        topLevers,
      }
    })

    return rollupAssembledProject({
      projectionMonths: months,
      tornadoPct,
      publishedRevisionNumber: detail.publishedRevisionNumber,
      draftRevisionNumber: detail.draftRevisionNumber,
      units,
      groups: detail.groups,
      planTopLevers: rollupPlanTopLevers(units),
    })
  }

  private async ensureCanonicalStartDate(plan: VcpPlan): Promise<void> {
    const startDate = canonicalPlanStartDate(plan.startDate)
    if (plan.startDate === startDate) return
    if (plan.status === 'active' || plan.status === 'closed') {
      const draft = await this.draftRevisionNumber(plan.id)
      if (draft == null) return
    }
    plan.startDate = startDate
    plan.endDate = derivePlanEndDate(startDate, plan.projectionMonths)
    await this.dataSource.getRepository(VcpPlan).save(plan)
  }

  private async requirePlan(
    ownerOrgId: number,
    planSlug: string,
    em?: EntityManager,
  ): Promise<VcpPlan> {
    const plan = await (em ?? this.dataSource).getRepository(VcpPlan).findOne({
      where: { slug: planSlug, orgId: ownerOrgId, deactivatedAt: IsNull() },
    })
    if (plan == null) throw new VcpPlanNotFoundError()
    return plan
  }

  private async requireGroup(planId: number, groupSlug: string): Promise<VcpPlanGroup> {
    const group = await this.dataSource.getRepository(VcpPlanGroup).findOne({
      where: { slug: groupSlug, planId, deactivatedAt: IsNull() },
    })
    if (group == null) throw new VcpPlanValidationError(`Group not found: ${groupSlug}`)
    return group
  }

  private async requireUnit(planId: number, unitSlug: string): Promise<VcpPlanUnit> {
    const unit = await this.dataSource.getRepository(VcpPlanUnit).findOne({
      where: { slug: unitSlug, planId, deactivatedAt: IsNull() },
    })
    if (unit == null) throw new VcpPlanValidationError(`Unit not found: ${unitSlug}`)
    return unit
  }

  private async isDescendantGroup(
    planId: number,
    ancestorId: number,
    candidateId: number,
  ): Promise<boolean> {
    const groups = await this.dataSource.getRepository(VcpPlanGroup).find({
      where: { planId, deactivatedAt: IsNull() },
      select: ['id', 'parentGroupId'],
    })
    const parentById = new Map(groups.map((g) => [g.id, g.parentGroupId]))
    let cur: number | null = candidateId
    const seen = new Set<number>()
    while (cur != null) {
      if (cur === ancestorId) return true
      if (seen.has(cur)) break
      seen.add(cur)
      cur = parentById.get(cur) ?? null
    }
    return false
  }

  private async draftRevisionNumber(planId: number, em?: EntityManager): Promise<number | null> {
    const draft = await (em ?? this.dataSource).getRepository(VcpPlanRevision).findOne({
      where: { planId, status: 'draft', deactivatedAt: IsNull() },
    })
    return draft?.revisionNumber ?? null
  }

  private async assertWorkingWritable(
    plan: VcpPlan,
    kind: 'model' | 'structure' | 'refresh' | 'horizon',
  ): Promise<void> {
    if (plan.status !== 'active' && plan.status !== 'closed') return
    if (kind === 'refresh') {
      throw new VcpPlanConflictError(
        'refresh-from-actuals is not available after a plan is activated',
      )
    }
    const draft = await this.draftRevisionNumber(plan.id)
    if (draft == null) {
      throw new VcpPlanConflictError(
        'This plan is frozen. Start a draft revision to change the working model or structure.',
      )
    }
  }

  private async captureWorkingSnapshot(
    planId: number,
    em: EntityManager,
  ): Promise<VcpPlanWorkingSnapshot> {
    const groups = await em.getRepository(VcpPlanGroup).find({ where: { planId } })
    const units = await em.getRepository(VcpPlanUnit).find({ where: { planId } })
    const groupById = new Map(groups.map((g) => [g.id, g]))
    return {
      groups: groups.map((g) => ({
        slug: g.slug,
        name: g.name,
        parentGroupSlug:
          g.parentGroupId != null ? (groupById.get(g.parentGroupId)?.slug ?? null) : null,
        sortOrder: g.sortOrder,
        deactivatedAt: g.deactivatedAt != null ? g.deactivatedAt.toISOString() : null,
      })),
      units: units.map((u) => ({
        slug: u.slug,
        label: u.label,
        groupSlug: u.groupId != null ? (groupById.get(u.groupId)?.slug ?? null) : null,
        targetOrgId: u.targetOrgId,
        locationId: u.locationId,
        operatingUnitId: u.operatingUnitId,
        scopeKey: u.scopeKey,
        model: u.model,
        sortOrder: u.sortOrder,
        deactivatedAt: u.deactivatedAt != null ? u.deactivatedAt.toISOString() : null,
      })),
    }
  }

  private async restoreWorkingSnapshot(
    planId: number,
    snapshot: VcpPlanWorkingSnapshot,
    em: EntityManager,
  ): Promise<void> {
    const groups = await em.getRepository(VcpPlanGroup).find({ where: { planId } })
    const units = await em.getRepository(VcpPlanUnit).find({ where: { planId } })
    const snapGroups = new Map(snapshot.groups.map((g) => [g.slug, g]))
    const snapUnits = new Map(snapshot.units.map((u) => [u.slug, u]))
    const now = new Date()

    for (const g of groups) {
      const snap = snapGroups.get(g.slug)
      if (snap == null) {
        g.deactivatedAt = now
        await em.save(g)
        continue
      }
      g.name = snap.name
      g.sortOrder = snap.sortOrder
      g.deactivatedAt = snap.deactivatedAt != null ? new Date(snap.deactivatedAt) : null
      await em.save(g)
    }
    const groupBySlug = new Map(groups.map((g) => [g.slug, g]))
    for (const g of groups) {
      const snap = snapGroups.get(g.slug)
      if (snap == null) continue
      g.parentGroupId =
        snap.parentGroupSlug != null ? (groupBySlug.get(snap.parentGroupSlug)?.id ?? null) : null
      await em.save(g)
    }

    for (const u of units) {
      const snap = snapUnits.get(u.slug)
      if (snap == null) {
        u.deactivatedAt = now
        u.scopeKey = null
        await em.save(u)
        continue
      }
      u.label = snap.label
      u.groupId = snap.groupSlug != null ? (groupBySlug.get(snap.groupSlug)?.id ?? null) : null
      u.targetOrgId = snap.targetOrgId
      u.locationId = snap.locationId
      u.operatingUnitId = snap.operatingUnitId
      u.scopeKey = snap.scopeKey
      u.model = snap.model
      u.sortOrder = snap.sortOrder
      u.deactivatedAt = snap.deactivatedAt != null ? new Date(snap.deactivatedAt) : null
      await em.save(u)
    }
  }

  async lockPlanRow(em: EntityManager, planId: number): Promise<void> {
    await em
      .getRepository(VcpPlan)
      .createQueryBuilder('p')
      .setLock('pessimistic_write')
      .where('p.id = :planId', { planId })
      .getOne()
  }

  private async assertScopeKeyAvailable(
    planId: number,
    scopeKey: string | null,
    excludeUnitId?: number,
    em?: EntityManager | DataSource,
  ): Promise<void> {
    if (scopeKey == null) return
    const repo = (em ?? this.dataSource).getRepository(VcpPlanUnit)
    const qb = repo
      .createQueryBuilder('u')
      .where('u.plan_id = :planId', { planId })
      .andWhere('u.scope_key = :scopeKey', { scopeKey })
      .andWhere('u.deactivated_at IS NULL')
    if (excludeUnitId != null) {
      qb.andWhere('u.id != :excludeUnitId', { excludeUnitId })
    }
    const existing = await qb.getOne()
    if (existing != null) {
      throw new VcpPlanValidationError(
        'A unit already exists for this target org/location on the plan',
      )
    }
  }

  private rethrowScopeKeyConflict(err: unknown): never {
    if (
      err instanceof QueryFailedError &&
      typeof err.message === 'string' &&
      (err.message.includes('UQ_vcp_plan_unit_plan_scope') || err.message.includes('Duplicate'))
    ) {
      throw new VcpPlanValidationError(
        'A unit already exists for this target org/location on the plan',
      )
    }
    throw err
  }

  private async resolveBreakoutLeafTarget(node: ArchimedesPlannerBreakoutNode): Promise<{
    targetOrgId: number
    locationId: number | null
    unattributed: boolean
  }> {
    if (node.kind === 'location') {
      if (node.slug == null) {
        throw new VcpPlanValidationError('Breakout location node missing slug')
      }
      const loc = await this.dataSource.getRepository(Location).findOne({
        where: { slug: node.slug, deactivatedAt: IsNull() },
        select: ['id', 'orgId'],
      })
      if (loc == null) {
        throw new VcpPlanValidationError(`Location not found: ${node.slug}`)
      }
      return { targetOrgId: loc.orgId, locationId: loc.id, unattributed: false }
    }

    const prefix = 'unattributed:'
    if (!node.id.startsWith(prefix)) {
      throw new VcpPlanValidationError('Invalid unattributed breakout node id')
    }
    const practiceSlug = node.id.slice(prefix.length)
    const org = await this.dataSource.getRepository(Org).findOne({
      where: { slug: practiceSlug, deactivatedAt: IsNull() },
      select: ['id'],
    })
    if (org == null) {
      throw new VcpPlanValidationError(`Practice org not found: ${practiceSlug}`)
    }
    return { targetOrgId: org.id, locationId: null, unattributed: true }
  }

  private async resolveBinding(
    principal: Principal,
    input: {
      targetOrgId: number | null | undefined
      locationId: number | null | undefined
      operatingUnitId?: number | null | undefined
      unattributed?: boolean
      scopeOrgIds?: number[]
    },
  ): Promise<{
    targetOrgId: number | null
    locationId: number | null
    operatingUnitId: number | null
    scopeKey: string | null
  }> {
    const orgId = input.targetOrgId ?? null
    const locId = input.locationId ?? null
    const ouId = input.operatingUnitId ?? null
    const isUnattributed = input.unattributed === true
    const scopeOrgIds = input.scopeOrgIds

    if (orgId == null && (locId != null || ouId != null || isUnattributed)) {
      throw new VcpPlanValidationError(
        'locationId, operatingUnitId, and unattributed require targetOrgId',
      )
    }

    if (isUnattributed && (locId != null || ouId != null)) {
      throw new VcpPlanValidationError(
        'unattributed is mutually exclusive with locationId and operatingUnitId',
      )
    }

    if (locId != null && ouId != null) {
      throw new VcpPlanValidationError('locationId and operatingUnitId are mutually exclusive')
    }

    if (locId === 0) {
      throw new VcpPlanValidationError('locationId not found on target organization')
    }

    if (orgId == null) {
      return { targetOrgId: null, locationId: null, operatingUnitId: null, scopeKey: null }
    }

    // Attribution, not a session switch: same membership as IWMS location lists,
    // intersected with per-person vcp.planner practice assignment when active.
    // Do not call CrossOrgAccessResolver here (R0.5 / identity §6.3).
    const allowedOrgIds = scopeOrgIds ?? (await this.resolveAssignedPlannerScopeOrgIds(principal))
    if (!allowedOrgIds.includes(orgId)) {
      throw new VcpPlanForbiddenError('Target organization is outside operational scope')
    }

    const org = await this.dataSource.getRepository(Org).findOne({
      where: { id: orgId, deactivatedAt: IsNull() },
      select: ['id'],
    })
    if (org == null) throw new VcpPlanValidationError('targetOrgId not found')

    if (locId != null) {
      const loc = await this.dataSource.getRepository(Location).findOne({
        where: { id: locId, orgId, deactivatedAt: IsNull() },
        select: ['id'],
      })
      if (loc == null) {
        throw new VcpPlanValidationError('locationId not found on target organization')
      }
    }

    if (ouId != null) {
      const ou = await this.dataSource.getRepository(OperatingUnit).findOne({
        where: { id: ouId, orgId, deactivatedAt: IsNull() },
        select: ['id'],
      })
      if (ou == null) {
        throw new VcpPlanValidationError('operatingUnitId not found on target organization')
      }
    }

    return {
      targetOrgId: orgId,
      locationId: isUnattributed ? null : locId,
      operatingUnitId: isUnattributed ? null : ouId,
      scopeKey: vcpPlanUnitScopeKey(
        orgId,
        isUnattributed ? null : locId,
        isUnattributed ? null : ouId,
        isUnattributed,
      ),
    }
  }

  private async resolveAssignedPlannerScopeOrgIds(principal: Principal): Promise<number[]> {
    const base = await resolveOpsScopeOrgIds(this.dataSource, principal.effectiveOrgId)
    const assigned = await resolveAssignedPractices(this.dataSource, principal, 'vcp.planner')
    if (assigned.kind === 'none') return []
    if (assigned.kind === 'practices') {
      const allowed = new Set(assigned.practiceOrgIds)
      return base.filter((id) => allowed.has(id))
    }
    return base
  }

  async createFromBreakout(
    principal: Principal,
    body: CreateVcpPlanFromBreakoutRequest,
  ): Promise<VcpPlanDetailResponse> {
    const name = body.name.trim()
    if (name.length === 0) {
      throw new VcpPlanValidationError('name is required')
    }
    const projectionMonths = body.projectionMonths ?? 36
    const startDate = requireStartDate(body.startDate)
    const endDate = derivePlanEndDate(startDate, projectionMonths)
    const grantedLocationIds = inScopeLocationIds(principal.nonclinicalScope)
    const breakout = createVcpPlannerBreakoutService(this.dataSource)
    const breakoutData = await breakout.getBreakout(
      principal.effectiveOrgId,
      body.actualsHorizon,
      grantedLocationIds,
    )

    const nodeById = new Map(breakoutData.nodes.map((n) => [n.id, n]))
    const leafNodes = breakoutData.nodes.filter(
      (n) => n.kind === 'location' || n.kind === 'unattributed',
    )
    const scopeOrgIds = await this.resolveAssignedPlannerScopeOrgIds(principal)

    type ResolvedLeaf = {
      node: (typeof leafNodes)[number]
      targetOrgId: number
      locationId: number | null
      unattributed: boolean
    }
    const resolvedLeaves: ResolvedLeaf[] = []
    for (const node of leafNodes) {
      const resolved = await this.resolveBreakoutLeafTarget(node)
      // Not in directed ops scope (IWMS location-list membership) — skip rather
      // than 403 the whole create. Hanging under Total is arrangement only (R0.5 / ADR-0006).
      if (!scopeOrgIds.includes(resolved.targetOrgId)) continue
      resolvedLeaves.push({ node, ...resolved })
    }
    if (resolvedLeaves.length === 0) {
      throw new VcpPlanValidationError(
        'No location or unattributed sites in scope to create a plan from actuals',
      )
    }

    const groupKinds = new Set(['network', 'practice', 'operating_unit'])
    const neededGroupIds = new Set<string>()
    for (const leaf of resolvedLeaves) {
      let parentId = leaf.node.parentId
      while (parentId != null) {
        const parent = nodeById.get(parentId)
        if (parent == null || !groupKinds.has(parent.kind)) break
        neededGroupIds.add(parent.id)
        parentId = parent.parentId
      }
    }
    const groupNodes = breakoutData.nodes.filter((n) => neededGroupIds.has(n.id))
    const depthOf = (nodeId: string): number => {
      let depth = 0
      let cur = nodeById.get(nodeId)
      while (cur?.parentId != null) {
        depth += 1
        cur = nodeById.get(cur.parentId)
      }
      return depth
    }
    groupNodes.sort((a, b) => depthOf(a.id) - depthOf(b.id) || a.name.localeCompare(b.name))

    const plan = await this.dataSource.transaction(async (em) => {
      const row = em.create(VcpPlan, {
        orgId: principal.effectiveOrgId,
        name,
        status: 'draft',
        kind: 'planner',
        startDate,
        endDate,
        projectionMonths,
        defaultModel: null,
        notes: null,
        hydrationVersion: PLAN_HYDRATION_VERSION,
      })
      await em.save(row)
      await this.lockPlanRow(em, row.id)

      const breakoutGroupIdToSlug = new Map<string, string>()
      const breakoutGroupIdToDbId = new Map<string, number>()
      let groupSort = 0
      for (const node of groupNodes) {
        let parentGroupId: number | null = null
        if (node.parentId != null) {
          const parent = nodeById.get(node.parentId)
          if (parent != null && groupKinds.has(parent.kind)) {
            parentGroupId = breakoutGroupIdToDbId.get(parent.id) ?? null
          }
        }
        const group = em.create(VcpPlanGroup, {
          planId: row.id,
          name: node.name,
          parentGroupId,
          sortOrder: groupSort++,
        })
        await em.save(group)
        breakoutGroupIdToSlug.set(node.id, group.slug)
        breakoutGroupIdToDbId.set(node.id, group.id)
      }

      const siblingUnitSort = new Map<number | null, number>()
      const nextUnitSort = (gid: number | null): number => {
        const n = siblingUnitSort.get(gid) ?? 0
        siblingUnitSort.set(gid, n + 1)
        return n
      }

      for (const leaf of resolvedLeaves) {
        const { node, targetOrgId, locationId, unattributed } = leaf
        let groupId: number | null = null
        if (node.parentId != null) {
          const parent = nodeById.get(node.parentId)
          if (parent != null && groupKinds.has(parent.kind)) {
            groupId = breakoutGroupIdToDbId.get(parent.id) ?? null
          }
        }

        const binding = await this.resolveBinding(principal, {
          targetOrgId,
          locationId,
          operatingUnitId: null,
          unattributed,
          scopeOrgIds,
        })
        await this.assertScopeKeyAvailable(row.id, binding.scopeKey, undefined, em)

        const unit = em.create(VcpPlanUnit, {
          planId: row.id,
          groupId,
          label: node.name,
          targetOrgId: binding.targetOrgId,
          locationId: binding.locationId,
          operatingUnitId: binding.operatingUnitId,
          scopeKey: binding.scopeKey,
          model: unitModelFromHydratedBase(node.hydratedBase, node.pulledKeys),
          sortOrder: nextUnitSort(groupId),
        })
        await em.save(unit)
      }

      return row
    })

    return this.getDetail(principal.effectiveOrgId, plan.slug)
  }

  async refreshFromActuals(
    principal: Principal,
    planSlug: string,
    body: RefreshVcpPlanFromActualsRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(principal.effectiveOrgId, planSlug)
    await this.assertWorkingWritable(plan, 'refresh')
    if (plan.kind !== 'planner') {
      throw new VcpPlanNotFoundError()
    }

    const grantedLocationIds = inScopeLocationIds(principal.nonclinicalScope)
    const breakout = createVcpPlannerBreakoutService(this.dataSource)
    const breakoutData = await breakout.getBreakout(
      principal.effectiveOrgId,
      body.actualsHorizon,
      grantedLocationIds,
    )
    const hydratedByNodeId = new Map(breakoutData.nodes.map((n) => [n.id, n.hydratedBase] as const))

    const detail = await this.getDetail(principal.effectiveOrgId, plan.slug)
    await this.dataSource.transaction(async (em) => {
      await this.lockPlanRow(em, plan.id)
      const stored = await em.getRepository(VcpPlan).findOne({ where: { id: plan.id } })
      const dropOverrides = stored != null && stored.hydrationVersion < PLAN_HYDRATION_VERSION
      for (const u of detail.units) {
        const nodeId = breakoutNodeIdForUnit(u)
        if (nodeId == null) continue
        const hydrated = hydratedByNodeId.get(nodeId)
        if (hydrated == null) continue
        const unit = await em.getRepository(VcpPlanUnit).findOne({
          where: { planId: plan.id, slug: u.slug, deactivatedAt: IsNull() },
        })
        if (unit == null) continue
        const node = breakoutData.nodes.find((candidate) => candidate.id === nodeId)
        const model = dropOverrides ? dropHydrationOverrides(unit.model) : unit.model
        unit.model = {
          ...refreshUnitModelBase(model, hydrated),
          pulledKeys: node?.pulledKeys ?? unit.model.pulledKeys,
        }
        await em.save(unit)
      }
      if (stored != null) {
        stored.hydrationVersion = PLAN_HYDRATION_VERSION
        await em.save(stored)
      }
    })

    return this.getDetail(principal.effectiveOrgId, plan.slug)
  }

  private async writeFrozenSeries(
    em: EntityManager,
    plan: VcpPlan,
    revisionNumber: number,
    projected: VcpPlanProjectResponse,
    opts?: { fromMonth?: VcpPlanMonth; copyCompletedFrom?: number; preservePublishedAt?: boolean },
  ): Promise<number> {
    let written = 0
    const units = await em.getRepository(VcpPlanUnit).find({
      where: { planId: plan.id },
    })
    const unitBySlug = new Map(units.map((u) => [u.slug, u]))
    const groups = await em.getRepository(VcpPlanGroup).find({ where: { planId: plan.id } })
    const groupBySlug = new Map(groups.map((g) => [g.slug, g]))
    const groupParentSlug = (slug: string | null): string | null => {
      if (slug == null) return null
      const g = groupBySlug.get(slug)
      if (g?.parentGroupId == null) return null
      return groups.find((p) => p.id === g.parentGroupId)?.slug ?? null
    }

    let rev = await em.getRepository(VcpPlanRevision).findOne({
      where: { planId: plan.id, revisionNumber },
    })
    if (rev == null) {
      rev = em.create(VcpPlanRevision, {
        planId: plan.id,
        revisionNumber,
        status: 'published',
        publishedAt: new Date(),
      })
      await em.save(rev)
    } else {
      rev.status = 'published'
      if (opts?.preservePublishedAt !== true) {
        rev.publishedAt = new Date()
      }
      await em.save(rev)
    }

    const priorRows =
      opts?.copyCompletedFrom != null
        ? await em.getRepository(VcpPlanFrozenMonth).find({
            where: {
              planId: plan.id,
              revisionNumber: opts.copyCompletedFrom,
              deactivatedAt: IsNull(),
            },
          })
        : []

    const authoredDrivers = new Map(
      units.map((row) => [row.slug, activeScenarioAuthoredDrivers(row.model)]),
    )
    for (const u of projected.units) {
      const row = unitBySlug.get(u.unitSlug)
      if (row == null) continue
      const endMonth = activeScenarioEndMonth(row.model)
      const baselineByCal = new Map(
        u.baselineSim.series.map((p) => [`${p.year}-${p.monthOfYear}`, p]),
      )
      const groupName = u.groupSlug != null ? (groupBySlug.get(u.groupSlug)?.name ?? null) : null
      for (const pt of u.sim.series) {
        const cal: VcpPlanMonth = { year: pt.year, month: pt.monthOfYear }
        const afterFrom = opts?.fromMonth == null || comparePlanMonths(cal, opts.fromMonth) >= 0
        if (endMonth != null && comparePlanMonths(cal, endMonth) > 0 && afterFrom) {
          continue
        }
        if (opts?.fromMonth != null && comparePlanMonths(cal, opts.fromMonth) < 0) {
          const prior = priorRows.find(
            (p) => p.unitId === row.id && p.year === cal.year && p.month === cal.month,
          )
          if (prior != null) {
            const copy = em.create(VcpPlanFrozenMonth, {
              planId: plan.id,
              revisionNumber,
              unitId: prior.unitId,
              year: prior.year,
              month: prior.month,
              unitSlug: prior.unitSlug,
              label: prior.label,
              scopeKey: prior.scopeKey,
              locationId: prior.locationId,
              payload: prior.payload,
              projectionMonths: prior.projectionMonths,
            })
            await em.save(copy)
            written += 1
            continue
          }
          // New unit on this draft: persist assembled actuals rather than drop history.
        }
        const committed = pt.committed ?? {
          revenuePriv: pt.revPriv,
          revenueTpa: pt.revTpa,
          unitsPriv: pt.haidPriv,
          unitsTpa: pt.haidTpa,
          newBuyersPriv: pt.buyersPriv,
          newBuyersTpa: pt.fitsTpa,
          hoursAvailable: isVcpPlanUnitUnattributed(row.scopeKey)
            ? null
            : row.model.base.availableHours,
        }
        const basePt = baselineByCal.get(`${cal.year}-${cal.month}`)
        const baseCommitted = basePt?.committed ?? {
          revenuePriv: basePt?.revPriv ?? 0,
          revenueTpa: basePt?.revTpa ?? 0,
          unitsPriv: basePt?.haidPriv ?? 0,
          unitsTpa: basePt?.haidTpa ?? 0,
          newBuyersPriv: basePt?.buyersPriv ?? 0,
          newBuyersTpa: basePt?.fitsTpa ?? 0,
          hoursAvailable: committed.hoursAvailable,
        }
        const engineHours =
          pt.engine?.hoursAvailable ?? (pt.completed ? null : committed.hoursAvailable)
        const payload: VcpPlanFrozenMonthPayload = {
          drivers: { ...(authoredDrivers.get(row.slug)?.[monthKey(cal)] ?? {}) },
          engine: {
            revenue: pt.engine?.revenue ?? pt.revenue,
            revPriv: pt.engine?.revPriv ?? pt.revPriv,
            revTpa: pt.engine?.revTpa ?? pt.revTpa,
            haidPriv: pt.engine?.haidPriv ?? pt.haidPriv,
            haidTpa: pt.engine?.haidTpa ?? pt.haidTpa,
            newBuyers: pt.engine?.newBuyers ?? pt.newBuyers,
            buyersPriv: pt.engine?.buyersPriv ?? pt.buyersPriv,
            fitsTpa: pt.engine?.fitsTpa ?? pt.fitsTpa,
            hoursAvailable: engineHours,
          },
          outputs: {
            ...committed,
            revenuePriv: dollarsToCents(committed.revenuePriv),
            revenueTpa: dollarsToCents(committed.revenueTpa),
          },
          baseline: {
            engine: {
              revenue: basePt?.engine?.revenue ?? basePt?.revenue ?? 0,
              revPriv: basePt?.engine?.revPriv ?? basePt?.revPriv ?? 0,
              revTpa: basePt?.engine?.revTpa ?? basePt?.revTpa ?? 0,
              haidPriv: basePt?.engine?.haidPriv ?? basePt?.haidPriv ?? 0,
              haidTpa: basePt?.engine?.haidTpa ?? basePt?.haidTpa ?? 0,
              newBuyers: basePt?.engine?.newBuyers ?? basePt?.newBuyers ?? 0,
              buyersPriv: basePt?.engine?.buyersPriv ?? basePt?.buyersPriv ?? 0,
              fitsTpa: basePt?.engine?.fitsTpa ?? basePt?.fitsTpa ?? 0,
              hoursAvailable:
                basePt?.engine?.hoursAvailable ??
                (pt.completed ? null : baseCommitted.hoursAvailable),
            },
            outputs: {
              ...baseCommitted,
              revenuePriv: dollarsToCents(baseCommitted.revenuePriv),
              revenueTpa: dollarsToCents(baseCommitted.revenueTpa),
            },
          },
          groupSlug: u.groupSlug,
          groupName,
          parentGroupSlug: groupParentSlug(u.groupSlug),
          db: pt.DB,
        }
        const frozen = em.create(VcpPlanFrozenMonth, {
          planId: plan.id,
          revisionNumber,
          unitId: row.id,
          year: cal.year,
          month: cal.month,
          unitSlug: row.slug,
          label: row.label,
          scopeKey: row.scopeKey,
          locationId: row.locationId,
          payload,
          projectionMonths: plan.projectionMonths,
        })
        await em.save(frozen)
        written += 1
      }
    }
    return written
  }

  async startDraftRevision(ownerOrgId: number, planSlug: string): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    if (plan.status === 'closed') {
      throw new VcpPlanConflictError('Closed plans cannot start a revision')
    }
    if (plan.status !== 'active') {
      throw new VcpPlanValidationError('Revisions start after a plan is activated')
    }
    await this.dataSource.transaction(async (em) => {
      await this.lockPlanRow(em, plan.id)
      const existing = await this.draftRevisionNumber(plan.id, em)
      if (existing != null) {
        throw new VcpPlanConflictError('A draft revision is already open')
      }
      const last = await em
        .getRepository(VcpPlanRevision)
        .createQueryBuilder('r')
        .where('r.plan_id = :planId', { planId: plan.id })
        .orderBy('r.revision_number', 'DESC')
        .getOne()
      const next = (last?.revisionNumber ?? plan.publishedRevisionNumber ?? 1) + 1
      const row = em.create(VcpPlanRevision, {
        planId: plan.id,
        revisionNumber: next,
        status: 'draft',
        workingSnapshot: await this.captureWorkingSnapshot(plan.id, em),
      })
      await em.save(row)
      plan.updatedAt = new Date()
      await em.save(plan)
    })
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async discardDraftRevision(ownerOrgId: number, planSlug: string): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const draftNo = await this.draftRevisionNumber(plan.id)
    if (draftNo == null) throw new VcpPlanValidationError('No draft revision to discard')
    await this.dataSource.transaction(async (em) => {
      await this.lockPlanRow(em, plan.id)
      const draft = await em.getRepository(VcpPlanRevision).findOne({
        where: { planId: plan.id, revisionNumber: draftNo },
      })
      if (draft != null) {
        if (draft.workingSnapshot != null) {
          await this.restoreWorkingSnapshot(plan.id, draft.workingSnapshot, em)
        }
        draft.status = 'discarded'
        await em.save(draft)
      }
      plan.updatedAt = new Date()
      await em.save(plan)
    })
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async publishDraftRevision(
    ownerOrgId: number,
    planSlug: string,
  ): Promise<{ detail: VcpPlanDetailResponse; revisionNumber: number; planId: number }> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const draftNo = await this.draftRevisionNumber(plan.id)
    if (draftNo == null) throw new VcpPlanValidationError('No draft revision to publish')
    const prior = plan.publishedRevisionNumber
    if (prior == null) throw new VcpPlanValidationError('No published revision to amend')
    const detail = await this.getDetail(ownerOrgId, plan.slug)
    for (const u of detail.units) {
      assertEndMonthNotRetroactive(u.model)
    }
    const projected = await this.project(ownerOrgId, plan.slug, undefined, { stitch: 'force' })
    await this.dataSource.transaction(async (em) => {
      await this.lockPlanRow(em, plan.id)
      await this.writeFrozenSeries(em, plan, draftNo, projected, {
        fromMonth: currentPlanMonth(),
        copyCompletedFrom: prior,
      })
      plan.publishedRevisionNumber = draftNo
      plan.updatedAt = new Date()
      await em.save(plan)
    })
    return {
      detail: await this.getDetail(ownerOrgId, plan.slug),
      revisionNumber: draftNo,
      planId: plan.id,
    }
  }

  async listRevisions(
    ownerOrgId: number,
    planSlug: string,
  ): Promise<{
    publishedRevisionNumber: number | null
    revisions: Array<{
      revisionNumber: number
      status: 'draft' | 'published' | 'discarded'
      createdAt: string
      publishedAt: string | null
    }>
  }> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const rows = await this.dataSource.getRepository(VcpPlanRevision).find({
      where: { planId: plan.id, deactivatedAt: IsNull() },
      order: { revisionNumber: 'ASC' },
    })
    return {
      publishedRevisionNumber: plan.publishedRevisionNumber ?? null,
      revisions: rows.map((r) => ({
        revisionNumber: r.revisionNumber,
        status: r.status,
        createdAt: iso(r.createdAt),
        publishedAt: r.publishedAt != null ? iso(r.publishedAt) : null,
      })),
    }
  }

  async getRevision(
    ownerOrgId: number,
    planSlug: string,
    revisionNumber: number,
  ): Promise<VcpPlanProjectResponse> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const rows = await this.dataSource.getRepository(VcpPlanFrozenMonth).find({
      where: {
        planId: plan.id,
        revisionNumber,
        deactivatedAt: IsNull(),
      },
    })
    const byUnit = new Map<string, VcpPlanFrozenMonth[]>()
    const groupsBySlug = new Map<
      string,
      { slug: string; name: string; parentGroupSlug: string | null }
    >()
    for (const row of rows) {
      const list = byUnit.get(row.unitSlug) ?? []
      list.push(row)
      byUnit.set(row.unitSlug, list)
      const slug = row.payload.groupSlug
      if (slug != null && !groupsBySlug.has(slug)) {
        groupsBySlug.set(slug, {
          slug,
          name: row.payload.groupName ?? slug,
          parentGroupSlug: row.payload.parentGroupSlug ?? null,
        })
      }
    }
    const units = [...byUnit.entries()].map(([unitSlug, months]) => {
      const assembled = assembleFrozenUnitSeries(months)
      return {
        unitSlug,
        label: months[0]!.label,
        groupSlug: months[0]!.payload.groupSlug ?? null,
        sim: assembled.sim,
        baselineSim: assembled.baselineSim,
        topLevers: [],
      }
    })
    const now = new Date()
    const groups = [...groupsBySlug.values()].map((g) => ({
      slug: g.slug,
      name: g.name,
      parentGroupSlug: g.parentGroupSlug,
      sortOrder: 0,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    }))
    return rollupAssembledProject({
      projectionMonths: plan.projectionMonths,
      tornadoPct: 10,
      publishedRevisionNumber: plan.publishedRevisionNumber,
      draftRevisionNumber: await this.draftRevisionNumber(plan.id),
      leverRankingUnavailable: true,
      units,
      groups,
      planTopLevers: [],
    })
  }

  /** Rewrite one published revision's frozen months without moving publishedAt. */
  async refreezeKeepingPublishedAt(
    em: EntityManager,
    plan: VcpPlan,
    revisionNumber: number,
    projected: VcpPlanProjectResponse,
  ): Promise<number> {
    const existing = await em.getRepository(VcpPlanFrozenMonth).find({
      where: { planId: plan.id, revisionNumber, deactivatedAt: IsNull() },
    })
    if (existing.length > 0) {
      const now = new Date()
      for (const row of existing) row.deactivatedAt = now
      await em.save(existing)
    }
    return this.writeFrozenSeries(em, plan, revisionNumber, projected, {
      preservePublishedAt: true,
    })
  }
}

function unitModelFromHydratedBase(
  hydratedBase: ArchimedesInputs,
  pulledKeys: readonly ArchimedesPulledKey[],
): VcpPlanUnitModel {
  return {
    base: hydratedBase,
    throughputSource: 'demand',
    scenarios: [
      {
        id: VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID,
        name: 'Max utilization',
        color: VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR,
        throughputSource: 'hours',
        vals: { usedHours: Math.max(0, hydratedBase.availableHours) },
      },
    ],
    pulledKeys,
  }
}

const HYDRATION_OVERRIDE_KEYS = [
  'repurchaseRate',
  'declineRate',
  'declineIsAnnual',
  'existingSeenRate',
] as const

/** Drop scenario overrides replaced when a plan is still below the current hydration version. */
export function dropHydrationOverrides(model: VcpPlanUnitModel): VcpPlanUnitModel {
  const scenarios = model.scenarios?.map((scenario) => {
    const vals = { ...scenario.vals }
    for (const key of HYDRATION_OVERRIDE_KEYS) {
      delete (vals as Record<string, unknown>)[key]
    }
    const monthly =
      scenario.monthly == null
        ? scenario.monthly
        : Object.fromEntries(
            Object.entries(scenario.monthly).map(([month, override]) => {
              if (override.drivers == null) return [month, override]
              const drivers = { ...override.drivers }
              for (const key of HYDRATION_OVERRIDE_KEYS) {
                delete (drivers as Record<string, unknown>)[key]
              }
              return [month, { ...override, drivers }]
            }),
          )
    return { ...scenario, vals, monthly }
  })
  return { ...model, scenarios }
}

export function refreshUnitModelBase(
  model: VcpPlanUnitModel,
  hydratedBase: ArchimedesInputs,
): VcpPlanUnitModel {
  const scenarios = model.scenarios?.map((s) => {
    if (s.id !== VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID) return s
    return {
      ...s,
      vals: {
        ...s.vals,
        usedHours: Math.max(0, hydratedBase.availableHours),
      },
    }
  })
  return {
    ...model,
    base: hydratedBase,
    scenarios,
  }
}

export function breakoutNodeIdForUnit(unit: VcpPlanUnitResponse): string | null {
  if (unit.unattributed && unit.targetOrgSlug != null) {
    return `unattributed:${unit.targetOrgSlug}`
  }
  if (unit.locationSlug != null) {
    return `loc:${unit.locationSlug}`
  }
  if (unit.operatingUnitSlug != null) {
    return `ou:${unit.operatingUnitSlug}`
  }
  if (
    unit.targetOrgSlug != null &&
    unit.locationId == null &&
    unit.operatingUnitId == null &&
    !unit.unattributed
  ) {
    return `practice:${unit.targetOrgSlug}`
  }
  return null
}

export function createVcpPlanService(dataSource: DataSource): VcpPlanService {
  return new VcpPlanService(dataSource)
}
