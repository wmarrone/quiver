import { IsNull, LessThan, type DataSource } from 'typeorm'
import type { VcpPlanUnitModel, VcpPlanUnitResponse } from '@quiver/types'
import { appendAuditEvent } from '../audit/AuditLogWriter'
import { VCP_AUDIT_ACTIONS, VCP_AUDIT_RESOURCE_TYPES } from '../../audit/vcpAuditActions'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { VcpPlan } from '../../entities/VcpPlan'
import { VcpPlanRevision, type VcpPlanWorkingSnapshot } from '../../entities/VcpPlanRevision'
import { VcpPlanUnit } from '../../entities/VcpPlanUnit'
import { createVcpPlannerBreakoutService } from './vcpPlannerBreakoutService'
import { createVcpOrgRollupService } from './vcpOrgRollupService'
import { breakoutNodeIdForUnit, createVcpPlanService, refreshUnitModelBase } from './vcpPlanService'
import { ONE_TIME_REHYDRATE_VERSIONS, PLAN_HYDRATION_VERSION } from './vcpPlanHydrationVersion'

const DROPPED_OVERRIDE_KEYS = [
  'repurchaseRate',
  'declineRate',
  'declineIsAnnual',
  'existingSeenRate',
] as const

export type VcpPlanRehydrateCounts = {
  rehydrated: number
  failed: number
  skipped: number
  auditFailed: number
}

type UnitClass = 'matched' | 'unbound' | 'target_deactivated' | 'no_actuals' | 'out_of_rollup'

type SkipCounts = { unbound: number; targetDeactivated: number; noActuals: number }

/**
 * One-time re-hydrate of planner plans whose hydration version is behind.
 * T12 and full org scope, and the re-freeze of active and closed plans, run
 * only while PLAN_HYDRATION_VERSION is in ONE_TIME_REHYDRATE_VERSIONS.
 */
export async function rehydratePlannerPlans(
  dataSource: DataSource,
  input: { completedOrgIds: ReadonlySet<number> },
): Promise<VcpPlanRehydrateCounts> {
  const counts: VcpPlanRehydrateCounts = { rehydrated: 0, failed: 0, skipped: 0, auditFailed: 0 }
  const oneTimeVersions: readonly number[] = ONE_TIME_REHYDRATE_VERSIONS
  if (!oneTimeVersions.includes(PLAN_HYDRATION_VERSION)) {
    console.log(
      `[precompute] rehydrate skipped version=${PLAN_HYDRATION_VERSION} reason=outside_one_time_exception`,
    )
    return counts
  }

  let plans: VcpPlan[]
  let breakoutService: ReturnType<typeof createVcpPlannerBreakoutService>
  let rollupService: ReturnType<typeof createVcpOrgRollupService>
  let planService: ReturnType<typeof createVcpPlanService>
  try {
    plans = await dataSource.getRepository(VcpPlan).find({
      where: {
        kind: 'planner',
        deactivatedAt: IsNull(),
        hydrationVersion: LessThan(PLAN_HYDRATION_VERSION),
      },
    })
    breakoutService = createVcpPlannerBreakoutService(dataSource)
    rollupService = createVcpOrgRollupService(dataSource)
    planService = createVcpPlanService(dataSource)
  } catch (err) {
    counts.failed += 1
    console.log(`[precompute] rehydrate failed plan=- error=${errorClass(err)}`)
    return counts
  }
  const breakouts = new Map<number, Awaited<ReturnType<typeof breakoutService.getBreakout>>>()
  const rollupOrgIds = new Map<number, number[]>()

  for (const plan of plans) {
    try {
      const practiceOrgIds = await practiceOrgs(rollupService, rollupOrgIds, plan.orgId)
      if (rollupBlocks(practiceOrgIds, input.completedOrgIds)) {
        counts.skipped += 1
        continue
      }
      const breakout = await breakoutFor(breakoutService, breakouts, plan.orgId)
      const detail = await planService.getDetail(plan.orgId, plan.slug)
      const classes = await classifyUnits(dataSource, detail.units, breakout, practiceOrgIds)
      if (classes.some((row) => row.klass === 'out_of_rollup')) {
        const n = classes.filter((row) => row.klass === 'out_of_rollup').length
        console.log(
          `[precompute] rehydrate failed plan=${plan.slug} reason=out_of_rollup units=${n}`,
        )
        counts.failed += 1
        continue
      }

      const nodes = new Map(breakout.nodes.map((node) => [node.id, node]))
      const skipped = emptySkips()
      let unitsUpdated = 0
      let unitsAtpUnpulled = 0
      let unitsExistingSeenUnavailable = 0
      let frozenMonthsRewritten = 0
      await dataSource.transaction(async (em) => {
        await planService.lockPlanRow(em, plan.id)
        const stored = await em.getRepository(VcpPlanUnit).find({
          where: { planId: plan.id, deactivatedAt: IsNull() },
        })
        const bySlug = new Map(stored.map((unit) => [unit.slug, unit]))
        for (const row of classes) {
          if (row.klass === 'unbound') skipped.unbound += 1
          else if (row.klass === 'target_deactivated') skipped.targetDeactivated += 1
          else if (row.klass === 'no_actuals') skipped.noActuals += 1
          if (row.klass !== 'matched' || row.nodeId == null) continue
          const node = nodes.get(row.nodeId)
          const unit = bySlug.get(row.slug)
          if (node == null || unit == null) continue
          unit.model = applyHydratedModel(unit.model, node.hydratedBase, node.pulledKeys)
          const keys = unit.model.pulledKeys
          if (keys != null && !keys.includes('atp')) unitsAtpUnpulled += 1
          if (keys != null && unit.model.base.existingSeenRate == null) {
            unitsExistingSeenUnavailable += 1
          }
          await em.save(unit)
          unitsUpdated += 1
        }
        const draft = await em.getRepository(VcpPlanRevision).findOne({
          where: { planId: plan.id, status: 'draft' },
        })
        if (draft?.workingSnapshot != null) {
          draft.workingSnapshot = applySnapshot(draft.workingSnapshot, classes, nodes)
          await em.save(draft)
        }
        const row = await em.getRepository(VcpPlan).findOne({ where: { id: plan.id } })
        if (row == null) throw new Error('VcpPlanMissing')
        if (plan.status === 'active' || plan.status === 'closed') {
          const projected = await planService.project(plan.orgId, plan.slug, undefined, {
            stitch: 'off',
            em,
          })
          frozenMonthsRewritten = await planService.refreezeKeepingPublishedAt(
            em,
            row,
            plan.publishedRevisionNumber ?? 1,
            projected,
          )
        }
        row.hydrationVersion = PLAN_HYDRATION_VERSION
        await em.save(row)
      })

      counts.rehydrated += 1
      try {
        await appendAuditEvent(dataSource, {
          action: VCP_AUDIT_ACTIONS.PLAN_REHYDRATED,
          actorUserId: null,
          actorOrgId: plan.orgId,
          resourceType: VCP_AUDIT_RESOURCE_TYPES.plan,
          resourceId: plan.id,
          ipAddress: '127.0.0.1',
          requestPath: '/internal/vcp-plan-rehydrate',
          requestMethod: 'JOB',
          details: {
            planSlug: plan.slug,
            fromStatus: plan.status,
            unitsUpdated,
            unitsSkipped: skipped,
            unitsAtpUnpulled,
            unitsExistingSeenUnavailable,
            frozenMonthsRewritten,
            hydrationVersion: PLAN_HYDRATION_VERSION,
            horizon: 'T12',
            scope: 'org',
            refrozenAt: new Date().toISOString(),
          },
        })
      } catch (err) {
        counts.auditFailed += 1
        console.log(
          `[precompute] rehydrate audit-failed plan=${plan.slug} error=${errorClass(err)}`,
        )
      }
    } catch (err) {
      counts.failed += 1
      console.log(`[precompute] rehydrate failed plan=${plan.slug} error=${errorClass(err)}`)
    }
  }
  return counts
}

function errorClass(err: unknown): string {
  return err instanceof Error ? err.constructor.name : 'Error'
}

function emptySkips(): SkipCounts {
  return { unbound: 0, targetDeactivated: 0, noActuals: 0 }
}

/**
 * A plan is safe to read only when every practice in its rollup finished
 * precompute in this run. A practice that was never attempted is not complete.
 * A network plan org is not itself in that practice list, so it is not required
 * to have its own precompute row.
 */
function rollupBlocks(
  practiceOrgIds: readonly number[],
  completedOrgIds: ReadonlySet<number>,
): boolean {
  return practiceOrgIds.some((orgId) => !completedOrgIds.has(orgId))
}

async function practiceOrgs(
  rollupService: ReturnType<typeof createVcpOrgRollupService>,
  cache: Map<number, number[]>,
  orgId: number,
): Promise<number[]> {
  const cached = cache.get(orgId)
  if (cached != null) return cached
  const rollup = await rollupService.resolvePracticeOrgs(orgId, orgId)
  cache.set(orgId, rollup.orgIds)
  return rollup.orgIds
}

async function breakoutFor(
  breakoutService: ReturnType<typeof createVcpPlannerBreakoutService>,
  cache: Map<number, Awaited<ReturnType<typeof breakoutService.getBreakout>>>,
  orgId: number,
) {
  const cached = cache.get(orgId)
  if (cached != null) return cached
  const breakout = await breakoutService.getBreakout(orgId, 'T12', null)
  cache.set(orgId, breakout)
  return breakout
}

async function classifyUnits(
  dataSource: DataSource,
  units: readonly VcpPlanUnitResponse[],
  breakout: { nodes: ReadonlyArray<{ id: string }> },
  practiceOrgIds: readonly number[],
): Promise<Array<{ slug: string; nodeId: string | null; klass: UnitClass }>> {
  const present = new Set(breakout.nodes.map((node) => node.id))
  const rollup = new Set(practiceOrgIds)
  const out: Array<{ slug: string; nodeId: string | null; klass: UnitClass }> = []
  for (const unit of units) {
    const nodeId = breakoutNodeIdForUnit(unit)
    if (nodeId == null) {
      out.push({ slug: unit.slug, nodeId, klass: 'unbound' })
      continue
    }
    if (present.has(nodeId)) {
      out.push({ slug: unit.slug, nodeId, klass: 'matched' })
      continue
    }
    if (await targetIsDeactivated(dataSource, unit)) {
      out.push({ slug: unit.slug, nodeId, klass: 'target_deactivated' })
      continue
    }
    const orgId = await boundOrgId(dataSource, unit)
    if (orgId != null && rollup.has(orgId)) {
      out.push({ slug: unit.slug, nodeId, klass: 'no_actuals' })
      continue
    }
    out.push({ slug: unit.slug, nodeId, klass: 'out_of_rollup' })
  }
  return out
}

/**
 * Location and operating-unit binds store the practice on targetOrgId.
 * A row that only has the location or operating unit still classifies by that
 * practice, so a missing targetOrgId is not treated as outside the rollup.
 */
async function boundOrgId(
  dataSource: DataSource,
  unit: { locationId: number | null; operatingUnitId: number | null; targetOrgId: number | null },
): Promise<number | null> {
  if (unit.targetOrgId != null) return unit.targetOrgId
  if (unit.locationId != null) {
    const row = await dataSource.getRepository(Location).findOne({
      where: { id: unit.locationId },
      select: ['id', 'orgId'],
    })
    return row?.orgId ?? null
  }
  if (unit.operatingUnitId != null) {
    const row = await dataSource.getRepository(OperatingUnit).findOne({
      where: { id: unit.operatingUnitId },
      select: ['id', 'orgId'],
    })
    return row?.orgId ?? null
  }
  return null
}

async function targetIsDeactivated(
  dataSource: DataSource,
  unit: { locationId: number | null; operatingUnitId: number | null; targetOrgId: number | null },
): Promise<boolean> {
  if (unit.locationId != null) {
    const row = await dataSource.getRepository(Location).findOne({ where: { id: unit.locationId } })
    return row?.deactivatedAt != null
  }
  if (unit.operatingUnitId != null) {
    const row = await dataSource
      .getRepository(OperatingUnit)
      .findOne({ where: { id: unit.operatingUnitId } })
    return row?.deactivatedAt != null
  }
  if (unit.targetOrgId != null) {
    const row = await dataSource.getRepository(Org).findOne({ where: { id: unit.targetOrgId } })
    return row?.deactivatedAt != null
  }
  return false
}

function applyHydratedModel(
  model: VcpPlanUnitModel,
  hydratedBase: VcpPlanUnitModel['base'],
  pulledKeys: VcpPlanUnitModel['pulledKeys'],
): VcpPlanUnitModel {
  const next = refreshUnitModelBase(dropOverrides(model), hydratedBase)
  return { ...next, pulledKeys }
}

function dropOverrides(model: VcpPlanUnitModel): VcpPlanUnitModel {
  const scenarios = model.scenarios?.map((scenario) => {
    const vals = { ...scenario.vals }
    for (const key of DROPPED_OVERRIDE_KEYS) {
      delete (vals as Record<string, unknown>)[key]
    }
    const monthly =
      scenario.monthly == null
        ? scenario.monthly
        : Object.fromEntries(
            Object.entries(scenario.monthly).map(([month, override]) => {
              if (override.drivers == null) return [month, override]
              const drivers = { ...override.drivers }
              for (const key of DROPPED_OVERRIDE_KEYS) {
                delete (drivers as Record<string, unknown>)[key]
              }
              return [month, { ...override, drivers }]
            }),
          )
    return { ...scenario, vals, monthly }
  })
  return { ...model, scenarios }
}

function applySnapshot(
  snapshot: VcpPlanWorkingSnapshot,
  classes: ReadonlyArray<{ slug: string; nodeId: string | null; klass: UnitClass }>,
  nodes: Map<
    string,
    { hydratedBase: VcpPlanUnitModel['base']; pulledKeys: VcpPlanUnitModel['pulledKeys'] }
  >,
): VcpPlanWorkingSnapshot {
  const bySlug = new Map(classes.map((row) => [row.slug, row]))
  return {
    ...snapshot,
    units: snapshot.units.map((unit) => {
      const row = bySlug.get(unit.slug)
      if (row == null || row.klass !== 'matched' || row.nodeId == null) return unit
      const node = nodes.get(row.nodeId)
      if (node == null) return unit
      return {
        ...unit,
        model: applyHydratedModel(unit.model, node.hydratedBase, node.pulledKeys),
      }
    }),
  }
}
