import { In, IsNull, QueryFailedError, type DataSource, type EntityManager } from 'typeorm'
import {
  canTransitionVcpPlanStatus,
  effectiveUnitInputs,
  isVcpPlanUnitUnattributed,
  vcpPlanUnitScopeKey,
  VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR,
  VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesPlannerBreakoutNode,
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
  type VcpPlanProjectResponse,
  type VcpPlanStatus,
  type VcpPlanUnitModel,
  type VcpPlanUnitResponse,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { VcpPlan } from '../../entities/VcpPlan'
import { VcpPlanGroup } from '../../entities/VcpPlanGroup'
import { VcpPlanUnit } from '../../entities/VcpPlanUnit'
import type { Principal } from '../../types/principal'
import { DEFAULT_DIFFICULTY, DEFAULT_INPUTS } from '../archimedes/defaults'
import { resolveThroughputInputs } from '../archimedes/resolveThroughput'
import { computeArchimedesSensitivity } from '../archimedes/sensitivity'
import { simulateArchimedes } from '../archimedes/simulate'
import { resolveOpsScopeOrgIds } from '../operational/resolveOpsScope'
import { createVcpPlannerBreakoutService } from './vcpPlannerBreakoutService'
import { inScopeLocationIds } from '../authz/resolveNonclinicalScope'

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

function iso(d: Date): string {
  return d.toISOString()
}

function emptyModel(): VcpPlanUnitModel {
  return { base: { ...DEFAULT_INPUTS } }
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
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const [groups, units] = await Promise.all([
      this.dataSource.getRepository(VcpPlanGroup).find({
        where: { planId: plan.id, deactivatedAt: IsNull() },
        order: { sortOrder: 'ASC', id: 'ASC' },
      }),
      this.dataSource.getRepository(VcpPlanUnit).find({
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
        ? await this.dataSource.getRepository(Org).find({
            where: { id: In(orgIds) },
            select: ['id', 'slug', 'name'],
          })
        : []
    const locations =
      locationIds.length > 0
        ? await this.dataSource.getRepository(Location).find({
            where: { id: In(locationIds) },
            select: ['id', 'slug', 'name'],
          })
        : []
    const operatingUnits =
      operatingUnitIds.length > 0
        ? await this.dataSource.getRepository(OperatingUnit).find({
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
      startDate: plan.startDate,
      endDate: plan.endDate,
      projectionMonths: plan.projectionMonths,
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
    // Seed copy-on-create defaults from explicit defaultModel or the initial unit model.
    const defaultModel =
      body.defaultModel !== undefined ? body.defaultModel : (body.initialUnit?.model ?? null)

    const plan = await this.dataSource.transaction(async (em) => {
      const row = em.create(VcpPlan, {
        orgId: ownerOrgId,
        name,
        status: 'draft',
        kind,
        startDate: body.startDate ?? null,
        endDate: body.endDate ?? null,
        projectionMonths,
        defaultModel,
        notes: body.notes ?? null,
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
    if (body.name != null) {
      const name = body.name.trim()
      if (name.length === 0) throw new VcpPlanValidationError('name cannot be empty')
      plan.name = name
    }
    if (body.startDate !== undefined) plan.startDate = body.startDate
    if (body.endDate !== undefined) plan.endDate = body.endDate
    if (body.projectionMonths != null) plan.projectionMonths = body.projectionMonths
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
    detail: VcpPlanDetailResponse
  }> {
    const plan = await this.requirePlan(ownerOrgId, planSlug)
    const fromStatus = plan.status
    if (!canTransitionVcpPlanStatus(fromStatus, status)) {
      throw new VcpPlanValidationError(
        `Cannot transition plan status from ${fromStatus} to ${status}`,
      )
    }
    plan.status = status
    await this.dataSource.getRepository(VcpPlan).save(plan)
    return {
      planId: plan.id,
      fromStatus,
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
    const group = await this.requireGroup(plan.id, groupSlug)
    const now = new Date()
    const parentId = group.parentGroupId

    await this.dataSource.transaction(async (em) => {
      group.deactivatedAt = now
      await em.save(group)
      await em
        .getRepository(VcpPlanGroup)
        .createQueryBuilder()
        .update()
        .set({ parentGroupId: parentId })
        .where('plan_id = :planId', { planId: plan.id })
        .andWhere('parent_group_id = :groupId', { groupId: group.id })
        .andWhere('deactivated_at IS NULL')
        .execute()
      await em
        .getRepository(VcpPlanUnit)
        .createQueryBuilder()
        .update()
        .set({ groupId: parentId })
        .where('plan_id = :planId', { planId: plan.id })
        .andWhere('group_id = :groupId', { groupId: group.id })
        .andWhere('deactivated_at IS NULL')
        .execute()
    })

    return this.getDetail(ownerOrgId, plan.slug)
  }

  async createUnit(
    principal: Principal,
    planSlug: string,
    body: CreateVcpPlanUnitRequest,
  ): Promise<VcpPlanDetailResponse> {
    const plan = await this.requirePlan(principal.effectiveOrgId, planSlug)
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

    const model = body.model ?? plan.defaultModel ?? emptyModel()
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
    const unit = await this.requireUnit(plan.id, unitSlug)

    if (body.label != null) {
      const label = body.label.trim()
      if (label.length === 0) throw new VcpPlanValidationError('label cannot be empty')
      unit.label = label
    }
    if (body.sortOrder != null) unit.sortOrder = body.sortOrder
    if (body.model != null) unit.model = body.model

    if (body.groupSlug !== undefined) {
      if (body.groupSlug == null || body.groupSlug === '') {
        unit.groupId = null
      } else {
        const group = await this.requireGroup(plan.id, body.groupSlug)
        unit.groupId = group.id
      }
    }

    if (
      body.targetOrgId !== undefined ||
      body.locationId !== undefined ||
      body.operatingUnitId !== undefined ||
      body.unattributed !== undefined
    ) {
      const nextOrg = body.targetOrgId !== undefined ? body.targetOrgId : unit.targetOrgId
      const nextLoc =
        body.unattributed === true
          ? null
          : body.locationId !== undefined
            ? body.locationId
            : unit.locationId
      const nextOu =
        body.unattributed === true
          ? null
          : body.operatingUnitId !== undefined
            ? body.operatingUnitId
            : unit.operatingUnitId
      const nextUnattributed =
        body.unattributed !== undefined ? body.unattributed : isVcpPlanUnitUnattributed(unit.scopeKey)
      const binding = await this.resolveBinding(principal, {
        targetOrgId: nextOrg,
        locationId: nextLoc,
        operatingUnitId: nextOu,
        unattributed: nextUnattributed,
      })
      try {
        await this.dataSource.transaction(async (em) => {
          await this.lockPlanRow(em, plan.id)
          if (binding.scopeKey !== unit.scopeKey) {
            await this.assertScopeKeyAvailable(plan.id, binding.scopeKey, unit.id, em)
          }
          unit.targetOrgId = binding.targetOrgId
          unit.locationId = binding.locationId
          unit.operatingUnitId = binding.operatingUnitId
          unit.scopeKey = binding.scopeKey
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
    const unit = await this.requireUnit(plan.id, unitSlug)
    unit.deactivatedAt = new Date()
    unit.scopeKey = null
    await this.dataSource.getRepository(VcpPlanUnit).save(unit)
    return this.getDetail(ownerOrgId, plan.slug)
  }

  async project(
    ownerOrgId: number,
    planSlug: string,
    monthsOverride?: 12 | 24 | 36 | 60,
  ): Promise<VcpPlanProjectResponse> {
    const detail = await this.getDetail(ownerOrgId, planSlug)
    const months = monthsOverride ?? detail.projectionMonths
    const tornadoPct = resolvePlanTornadoPct(detail.units.map((u) => u.model.tornadoPct))

    const units = detail.units.map((u) => {
      const throughput = u.model.throughputSource ?? 'hours'
      const baselineResolved = resolveThroughputInputs({ ...u.model.base }, months, throughput)
      const baselineSim = simulateArchimedes(baselineResolved, months)
      const activeInputs = effectiveUnitInputs(u.model)
      const activeResolved = resolveThroughputInputs(activeInputs, months, throughput)
      const sim = simulateArchimedes(activeResolved, months)
      const difficulty: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
        ...DEFAULT_DIFFICULTY,
        ...u.model.difficulty,
      }
      // Freeze demand at the resolved mix (same as Calculator tornado).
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
      return {
        unitSlug: u.slug,
        label: u.label,
        groupSlug: u.groupSlug,
        sim,
        baselineSim,
        topLevers,
      }
    })

    let planCum = 0
    let planMonthly = 0
    let planAnnual = 0
    let planFinalMonthly = 0
    let planFinalAnnual = 0
    let baseCum = 0
    let baseMonthly = 0
    let baseAnnual = 0
    let baseFinalMonthly = 0
    let baseFinalAnnual = 0

    for (const u of units) {
      planCum += u.sim.cumRev
      planMonthly += u.sim.monthlyNow
      planAnnual += u.sim.annualNow
      planFinalMonthly += u.sim.finalMonthly
      planFinalAnnual += u.sim.finalAnnual
      baseCum += u.baselineSim.cumRev
      baseMonthly += u.baselineSim.monthlyNow
      baseAnnual += u.baselineSim.annualNow
      baseFinalMonthly += u.baselineSim.finalMonthly
      baseFinalAnnual += u.baselineSim.finalAnnual
    }

    const groupSubtotals = accumulateGroupSubtotals(
      units.map((u) => ({
        groupSlug: u.groupSlug,
        cumRev: u.sim.cumRev,
        monthlyNow: u.sim.monthlyNow,
        annualNow: u.sim.annualNow,
        finalMonthly: u.sim.finalMonthly,
        finalAnnual: u.sim.finalAnnual,
      })),
      detail.groups,
    )

    return {
      projectionMonths: months,
      tornadoPct,
      units,
      groupSubtotals,
      planTotal: {
        cumRev: planCum,
        monthlyNow: planMonthly,
        annualNow: planAnnual,
        finalMonthly: planFinalMonthly,
        finalAnnual: planFinalAnnual,
        unitCount: units.length,
      },
      planBaseline: {
        cumRev: baseCum,
        monthlyNow: baseMonthly,
        annualNow: baseAnnual,
        finalMonthly: baseFinalMonthly,
        finalAnnual: baseFinalAnnual,
      },
      planTopLevers: rollupPlanTopLevers(units),
    }
  }

  private async requirePlan(ownerOrgId: number, planSlug: string): Promise<VcpPlan> {
    const plan = await this.dataSource.getRepository(VcpPlan).findOne({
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

  private async lockPlanRow(em: EntityManager, planId: number): Promise<void> {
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

    // Attribution, not a session switch: same membership as IWMS location lists.
    // Do not call CrossOrgAccessResolver here (R0.5 / identity §6.3).
    const allowedOrgIds =
      scopeOrgIds ?? (await resolveOpsScopeOrgIds(this.dataSource, principal.effectiveOrgId))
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
      scopeKey: vcpPlanUnitScopeKey(orgId, isUnattributed ? null : locId, isUnattributed ? null : ouId, isUnattributed),
    }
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
    const scopeOrgIds = await resolveOpsScopeOrgIds(this.dataSource, principal.effectiveOrgId)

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
        startDate: null,
        endDate: null,
        projectionMonths,
        defaultModel: null,
        notes: null,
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
          model: unitModelFromHydratedBase(node.hydratedBase),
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
    const hydratedByNodeId = new Map(
      breakoutData.nodes.map((n) => [n.id, n.hydratedBase] as const),
    )

    const detail = await this.getDetail(principal.effectiveOrgId, plan.slug)
    await this.dataSource.transaction(async (em) => {
      await this.lockPlanRow(em, plan.id)
      for (const u of detail.units) {
        const nodeId = breakoutNodeIdForUnit(u)
        if (nodeId == null) continue
        const hydrated = hydratedByNodeId.get(nodeId)
        if (hydrated == null) continue
        const unit = await em.getRepository(VcpPlanUnit).findOne({
          where: { planId: plan.id, slug: u.slug, deactivatedAt: IsNull() },
        })
        if (unit == null) continue
        unit.model = refreshUnitModelBase(unit.model, hydrated)
        await em.save(unit)
      }
    })

    return this.getDetail(principal.effectiveOrgId, plan.slug)
  }
}

function unitModelFromHydratedBase(hydratedBase: ArchimedesInputs): VcpPlanUnitModel {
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
  }
}

function refreshUnitModelBase(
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

function breakoutNodeIdForUnit(unit: VcpPlanUnitResponse): string | null {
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
