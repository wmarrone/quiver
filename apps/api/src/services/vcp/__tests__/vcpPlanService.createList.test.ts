import { describe, expect, it } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { VcpPlan } from '../../../entities/VcpPlan'
import { VcpPlanGroup } from '../../../entities/VcpPlanGroup'
import { VcpPlanUnit } from '../../../entities/VcpPlanUnit'
import { createVcpPlanService } from '../vcpPlanService'
import type { ArchimedesInputs, VcpPlanUnitModel } from '@quiver/types'

type PlanRow = VcpPlan
type GroupRow = VcpPlanGroup
type UnitRow = VcpPlanUnit

function makeModel(atp: number): VcpPlanUnitModel {
  return { base: { ...DEFAULT_INPUTS, atp } satisfies ArchimedesInputs }
}

/**
 * Minimal in-memory DataSource covering create → list → getDetail for unbound plans.
 */
function makeMemoryDataSource() {
  let nextId = 1
  const plans: PlanRow[] = []
  const groups: GroupRow[] = []
  const units: UnitRow[] = []

  const assignSlug = (row: { slug?: string }) => {
    if (!row.slug) row.slug = `slug_${nextId}`
  }

  const repoFor = (entity: EntityTarget<unknown>) => {
    if (entity === VcpPlan) {
      return {
        create: (data: Partial<PlanRow>) => Object.assign(new VcpPlan(), data),
        save: async (row: PlanRow) => {
          assignSlug(row)
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            plans.push(row)
          } else {
            row.updatedAt = new Date()
          }
          return row
        },
        findOne: async (opts: {
          where: { slug?: string; orgId?: number; id?: number; deactivatedAt?: unknown }
        }) => {
          const w = opts.where
          return (
            plans.find(
              (p) =>
                p.deactivatedAt == null &&
                (w.id == null || p.id === w.id) &&
                (w.slug == null || p.slug === w.slug) &&
                (w.orgId == null || p.orgId === w.orgId),
            ) ?? null
          )
        },
        createQueryBuilder: () => {
          let status: string | undefined
          let ownerOrgId: number | undefined
          let lockId: number | undefined
          const qb = {
            where(sql: string, params: { ownerOrgId?: number; planId?: number }) {
              if (params.ownerOrgId != null) ownerOrgId = params.ownerOrgId
              if (params.planId != null) lockId = params.planId
              if (sql.includes('org_id')) ownerOrgId = params.ownerOrgId
              return qb
            },
            andWhere(sql: string, params?: { status?: string }) {
              if (sql.includes('status') && params?.status != null) status = params.status
              return qb
            },
            orderBy() {
              return qb
            },
            setLock() {
              return qb
            },
            async getOne() {
              if (lockId != null) {
                return plans.find((p) => p.id === lockId && p.deactivatedAt == null) ?? null
              }
              return null
            },
            async getMany() {
              return plans
                .filter(
                  (p) =>
                    p.deactivatedAt == null &&
                    p.orgId === ownerOrgId &&
                    (status == null || p.status === status),
                )
                .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
            },
          }
          return qb
        },
      }
    }
    if (entity === VcpPlanGroup) {
      return {
        create: (data: Partial<GroupRow>) => Object.assign(new VcpPlanGroup(), data),
        save: async (row: GroupRow) => {
          assignSlug(row)
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            groups.push(row)
          }
          return row
        },
        find: async (opts: {
          where: { planId: number; deactivatedAt?: unknown }
          order?: unknown
          select?: unknown
        }) => groups.filter((g) => g.planId === opts.where.planId && g.deactivatedAt == null),
        findOne: async (opts: {
          where: { slug?: string; planId?: number; deactivatedAt?: unknown }
        }) => {
          const w = opts.where
          return (
            groups.find(
              (g) =>
                g.deactivatedAt == null &&
                (w.slug == null || g.slug === w.slug) &&
                (w.planId == null || g.planId === w.planId),
            ) ?? null
          )
        },
        createQueryBuilder: () => {
          let planIds: number[] = []
          const qb = {
            select() {
              return qb
            },
            addSelect() {
              return qb
            },
            where(_sql: string, params: { planIds: number[] }) {
              planIds = params.planIds
              return qb
            },
            andWhere() {
              return qb
            },
            groupBy() {
              return qb
            },
            async getRawMany() {
              const counts = new Map<number, number>()
              for (const g of groups) {
                if (g.deactivatedAt != null || !planIds.includes(g.planId)) continue
                counts.set(g.planId, (counts.get(g.planId) ?? 0) + 1)
              }
              return [...counts.entries()].map(([planId, cnt]) => ({
                planId,
                cnt: String(cnt),
              }))
            },
          }
          return qb
        },
      }
    }
    if (entity === VcpPlanUnit) {
      return {
        create: (data: Partial<UnitRow>) => Object.assign(new VcpPlanUnit(), data),
        save: async (row: UnitRow) => {
          assignSlug(row)
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            units.push(row)
          }
          return row
        },
        find: async (opts: {
          where: { planId: number; deactivatedAt?: unknown }
          order?: unknown
        }) => units.filter((u) => u.planId === opts.where.planId && u.deactivatedAt == null),
        findOne: async (opts: {
          where: { slug?: string; planId?: number; deactivatedAt?: unknown }
        }) => {
          const w = opts.where
          return (
            units.find(
              (u) =>
                u.deactivatedAt == null &&
                (w.slug == null || u.slug === w.slug) &&
                (w.planId == null || u.planId === w.planId),
            ) ?? null
          )
        },
        createQueryBuilder: () => {
          let planIds: number[] = []
          const qb = {
            select() {
              return qb
            },
            addSelect() {
              return qb
            },
            where(_sql: string, params: { planIds: number[] }) {
              planIds = params.planIds
              return qb
            },
            andWhere() {
              return qb
            },
            groupBy() {
              return qb
            },
            async getRawMany() {
              const counts = new Map<number, number>()
              for (const u of units) {
                if (u.deactivatedAt != null || !planIds.includes(u.planId)) continue
                counts.set(u.planId, (counts.get(u.planId) ?? 0) + 1)
              }
              return [...counts.entries()].map(([planId, cnt]) => ({
                planId,
                cnt: String(cnt),
              }))
            },
            async getOne() {
              return null
            },
          }
          return qb
        },
      }
    }
    // Org / Location lookups unused for unbound create/list
    return {
      find: async () => [],
      findOne: async () => null,
    }
  }

  const em = {
    getRepository: (entity: EntityTarget<unknown>) => repoFor(entity),
    create: (entity: EntityTarget<unknown>, data: object) =>
      (repoFor(entity) as { create: (d: object) => object }).create(data),
    save: async (row: object) => {
      if (row instanceof VcpPlan) {
        return (repoFor(VcpPlan) as { save: (r: PlanRow) => Promise<PlanRow> }).save(row)
      }
      if (row instanceof VcpPlanUnit) {
        return (repoFor(VcpPlanUnit) as { save: (r: UnitRow) => Promise<UnitRow> }).save(row)
      }
      if (row instanceof VcpPlanGroup) {
        return (repoFor(VcpPlanGroup) as { save: (r: GroupRow) => Promise<GroupRow> }).save(row)
      }
      throw new Error('unexpected entity in save')
    },
  }

  const ds = {
    getRepository: (entity: EntityTarget<unknown>) => repoFor(entity),
    transaction: async <T>(fn: (manager: typeof em) => Promise<T>) => fn(em),
  }

  return {
    ds: ds as unknown as DataSource,
    plans,
    units,
    groups,
  }
}

describe('VcpPlanService create/list', () => {
  it('creates a draft plan, seeds defaultModel from initialUnit, and lists it', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const model = makeModel(3650)

    const detail = await service.create(42, {
      name: 'Demo plan',
      kind: 'calculator',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model },
    })

    expect(detail.name).toBe('Demo plan')
    expect(detail.status).toBe('draft')
    expect(detail.defaultModel?.base.atp).toBe(3650)
    expect(detail.units).toHaveLength(1)
    expect(detail.units[0]!.label).toBe('Primary')
    expect(detail.units[0]!.model.base.atp).toBe(3650)

    const listed = await service.list(42)
    expect(listed.plans).toHaveLength(1)
    expect(listed.plans[0]!.slug).toBe(detail.slug)
    expect(listed.plans[0]!.unitCount).toBe(1)
    expect(listed.plans[0]!.groupCount).toBe(0)
  })

  it('copies defaultModel onto units created without an explicit model', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const model = makeModel(4100)
    const detail = await service.create(7, {
      name: 'Seeded',
      defaultModel: model,
      initialUnit: { label: 'A', model },
    })

    const principal = {
      effectiveOrgId: 7,
      isAdmin: false,
    } as Parameters<typeof service.createUnit>[0]

    const after = await service.createUnit(principal, detail.slug, {
      label: 'West',
    })
    const west = after.units.find((u) => u.label === 'West')
    expect(west).toBeDefined()
    expect(west!.model.base.atp).toBe(4100)
  })

  it('projects with an explicit months override independent of plan.projectionMonths', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Horizon plan',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model: makeModel(3650) },
    })

    const at12 = await service.project(42, detail.slug, 12)
    const at36 = await service.project(42, detail.slug)
    const at60 = await service.project(42, detail.slug, 60)

    expect(at12.projectionMonths).toBe(12)
    expect(at36.projectionMonths).toBe(36)
    expect(at60.projectionMonths).toBe(60)
    expect(at12.units[0]!.sim.series).toHaveLength(12)
    expect(at12.units[0]!.baselineSim.series).toHaveLength(12)
    expect(at36.units[0]!.sim.series).toHaveLength(36)
    expect(at60.units[0]!.sim.series).toHaveLength(60)
    expect(at12.planTotal.cumRev).not.toBe(at60.planTotal.cumRev)
    expect(at36.planBaseline.cumRev).toBe(at36.planTotal.cumRev)
    expect(at36.tornadoPct).toBe(10)
    expect(at36.units[0]!.topLevers.length).toBeGreaterThan(0)
    expect(at36.planTopLevers.length).toBeGreaterThan(0)
  })

  it('projects Plan above Baseline when an active scenario lifts inputs', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const model: VcpPlanUnitModel = {
      ...makeModel(3000),
      activeScenarioId: 'goal',
      scenarios: [{ id: 'goal', name: 'Goal', color: '#047857', vals: { atp: 5000 } }],
    }
    const detail = await service.create(9, {
      name: 'Lift plan',
      initialUnit: { label: 'Primary', model },
    })

    const projected = await service.project(9, detail.slug, 12)
    expect(projected.planTotal.cumRev).toBeGreaterThan(projected.planBaseline.cumRev)
    expect(projected.units[0]!.sim.cumRev).toBeGreaterThan(projected.units[0]!.baselineSim.cumRev)
  })
})
