import { describe, expect, it } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { VcpPlanFrozenMonth } from '../../../entities/VcpPlanFrozenMonth'
import { VcpPlan } from '../../../entities/VcpPlan'
import { VcpPlanGroup } from '../../../entities/VcpPlanGroup'
import { VcpPlanRevision } from '../../../entities/VcpPlanRevision'
import { VcpPlanUnit } from '../../../entities/VcpPlanUnit'
import { centsToDollars } from '../vcpPlanMoney'
import { canonicalPlanStartDate, createVcpPlanService } from '../vcpPlanService'
import { PLAN_HYDRATION_VERSION } from '../vcpPlanHydrationVersion'
import type { ArchimedesInputs, VcpPlanUnitModel } from '@quiver/types'
import { currentPlanMonth, startDateFromPlanMonth } from '@quiver/types'

type PlanRow = VcpPlan
type GroupRow = VcpPlanGroup
type UnitRow = VcpPlanUnit

export function makeModel(atp: number): VcpPlanUnitModel {
  return { base: { ...DEFAULT_INPUTS, atp } satisfies ArchimedesInputs }
}

/**
 * Minimal in-memory DataSource covering create → list → getDetail for unbound plans.
 */
export function makeMemoryDataSource() {
  let nextId = 1
  const plans: PlanRow[] = []
  const groups: GroupRow[] = []
  const units: UnitRow[] = []
  const revisions: VcpPlanRevision[] = []
  const frozen: VcpPlanFrozenMonth[] = []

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
        }) =>
          groups.filter(
            (g) =>
              g.planId === opts.where.planId &&
              (opts.where.deactivatedAt === undefined || g.deactivatedAt == null),
          ),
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
        }) =>
          units.filter(
            (u) =>
              u.planId === opts.where.planId &&
              (opts.where.deactivatedAt === undefined || u.deactivatedAt == null),
          ),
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
    if (entity === VcpPlanFrozenMonth) {
      return {
        create: (data: Partial<VcpPlanFrozenMonth>) =>
          Object.assign(new VcpPlanFrozenMonth(), data),
        save: async (row: VcpPlanFrozenMonth) => {
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            frozen.push(row)
          }
          return row
        },
        find: async (opts?: { where?: { planId?: number; revisionNumber?: number } }) => {
          const w = opts?.where ?? {}
          return frozen.filter(
            (r) =>
              (w.planId == null || r.planId === w.planId) &&
              (w.revisionNumber == null || r.revisionNumber === w.revisionNumber) &&
              r.deactivatedAt == null,
          )
        },
      }
    }
    if (entity === VcpPlanRevision) {
      return {
        create: (data: Partial<VcpPlanRevision>) => Object.assign(new VcpPlanRevision(), data),
        save: async (row: VcpPlanRevision) => {
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            revisions.push(row)
          } else {
            row.updatedAt = new Date()
          }
          return row
        },
        findOne: async (opts: {
          where: {
            planId?: number
            status?: string
            revisionNumber?: number
            deactivatedAt?: unknown
          }
        }) => {
          const w = opts.where
          return (
            revisions.find(
              (r) =>
                (w.planId == null || r.planId === w.planId) &&
                (w.status == null || r.status === w.status) &&
                (w.revisionNumber == null || r.revisionNumber === w.revisionNumber) &&
                r.deactivatedAt == null,
            ) ?? null
          )
        },
        find: async () => revisions.filter((r) => r.deactivatedAt == null),
        createQueryBuilder: () => {
          let planId: number | undefined
          const qb = {
            where(_sql: string, params: { planId?: number }) {
              planId = params.planId
              return qb
            },
            orderBy() {
              return qb
            },
            async getOne() {
              const list = revisions.filter((r) => planId == null || r.planId === planId)
              return list.sort((a, b) => b.revisionNumber - a.revisionNumber)[0] ?? null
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
      if (Array.isArray(row)) {
        for (const item of row) await em.save(item)
        return row
      }
      if (row instanceof VcpPlan) {
        return (repoFor(VcpPlan) as { save: (r: PlanRow) => Promise<PlanRow> }).save(row)
      }
      if (row instanceof VcpPlanUnit) {
        return (repoFor(VcpPlanUnit) as { save: (r: UnitRow) => Promise<UnitRow> }).save(row)
      }
      if (row instanceof VcpPlanRevision) {
        return (
          repoFor(VcpPlanRevision) as { save: (r: VcpPlanRevision) => Promise<VcpPlanRevision> }
        ).save(row)
      }
      if (row instanceof VcpPlanFrozenMonth) {
        return (
          repoFor(VcpPlanFrozenMonth) as {
            save: (r: VcpPlanFrozenMonth) => Promise<VcpPlanFrozenMonth>
          }
        ).save(row)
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

describe('canonicalPlanStartDate', () => {
  it('keeps a UTC midnight on its calendar month and only uses Central time for a blank start', () => {
    expect(canonicalPlanStartDate('2026-01-01')).toBe('2026-01-01')
    expect(canonicalPlanStartDate('2026-01-01T00:00:00.000Z')).toBe('2026-01-01')
    expect(canonicalPlanStartDate(new Date('2026-01-01T00:00:00.000Z'))).toBe('2026-01-01')
    expect(canonicalPlanStartDate('2026-09-01T00:01:00.000Z')).toBe('2026-09-01')
    expect(canonicalPlanStartDate(new Date('2026-09-01T00:01:00.000Z'))).toBe('2026-09-01')
    expect(canonicalPlanStartDate('2025-12-31')).toBe('2026-01-01')
    expect(canonicalPlanStartDate('2027-03-15')).toBe('2027-03-01')
    expect(canonicalPlanStartDate(null, new Date('2026-09-01T00:01:00.000Z'))).toBe('2026-08-01')
    expect(startDateFromPlanMonth(currentPlanMonth())).toMatch(/^\d{4}-\d{2}-01$/)
  })
})

describe('VcpPlanService create/list', () => {
  it('stamps a new plan at the current hydration version', async () => {
    const { ds, plans } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    await service.create(42, {
      name: 'Current',
      kind: 'planner',
      startDate: '2027-03-01',
    })
    expect(plans[0]?.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)
  })

  it('creates a draft plan, seeds defaultModel from initialUnit, and lists it', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const model = makeModel(3650)

    const detail = await service.create(42, {
      name: 'Demo plan',
      kind: 'calculator',
      startDate: '2027-03-01',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model },
    })
    expect(detail.startDate).toBe('2027-03-01')
    expect(detail.endDate).toBe('2030-02-28')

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
      startDate: '2027-03-01',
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

  it('clamps a months override to the stored projectionMonths (view window)', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Horizon plan',
      startDate: '2027-03-01',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model: makeModel(3650) },
    })

    const at12 = await service.project(42, detail.slug, 12)
    const at36 = await service.project(42, detail.slug)
    const at60 = await service.project(42, detail.slug, 60)

    expect(at12.projectionMonths).toBe(12)
    expect(at36.projectionMonths).toBe(36)
    expect(at60.projectionMonths).toBe(36)
    expect(at12.units[0]!.sim.series).toHaveLength(12)
    expect(at12.units[0]!.baselineSim.series).toHaveLength(12)
    expect(at36.units[0]!.sim.series).toHaveLength(36)
    expect(at60.units[0]!.sim.series).toHaveLength(36)
    expect(at12.planTotal.cumRev).not.toBe(at36.planTotal.cumRev)
    expect(at36.planBaseline.cumRev).toBe(at36.planTotal.cumRev)
    expect(at36.tornadoPct).toBe(10)
    expect(at36.units[0]!.topLevers.length).toBeGreaterThan(0)
    expect(at36.planTopLevers.length).toBeGreaterThan(0)
  })

  it('labels projection months from the start calendar month', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Named months',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3650) },
    })
    const projected = await service.project(42, detail.slug)
    const series = projected.units[0]!.sim.series
    expect(series).toHaveLength(12)
    expect(series[0]).toMatchObject({ year: 2027, monthOfYear: 3, month: 1 })
    expect(series[11]).toMatchObject({ year: 2028, monthOfYear: 2, month: 12 })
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
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model },
    })

    const projected = await service.project(9, detail.slug, 12)
    expect(projected.planTotal.cumRev).toBeGreaterThan(projected.planBaseline.cumRev)
    expect(projected.units[0]!.sim.cumRev).toBeGreaterThan(projected.units[0]!.baselineSim.cumRev)
  })

  it('resolves a scheduled scenario demand-led without changing baselineSim', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const model: VcpPlanUnitModel = {
      base: { ...DEFAULT_INPUTS, atp: 3000, usedHours: 120, availableHours: 160 },
      throughputSource: 'hours',
      activeScenarioId: 'goal',
      scenarios: [
        {
          id: 'goal',
          name: 'Goal',
          color: '#047857',
          vals: { availNew: 40 },
          monthly: { '2027-06': { drivers: { availableHours: 80 } } },
        },
      ],
    }
    const detail = await service.create(9, {
      name: 'Demand pin',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary' },
    })
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 9 },
    })
    const unit = await ds.getRepository(VcpPlanUnit).findOne({
      where: { slug: detail.units[0]!.slug, planId: plan!.id },
    })
    unit!.scopeKey = 'org:9:unattributed'
    unit!.targetOrgId = 9
    unit!.model = model
    await ds.getRepository(VcpPlanUnit).save(unit!)
    const projected = await service.project(9, detail.slug, 12)
    const june = projected.units[0]!.sim.series.find((p) => p.year === 2027 && p.monthOfYear === 6)
    const juneBase = projected.units[0]!.baselineSim.series.find(
      (p) => p.year === 2027 && p.monthOfYear === 6,
    )
    expect(june).toBeDefined()
    expect(juneBase).toBeDefined()
    expect(june!.util).not.toBeCloseTo(juneBase!.util)
    const unscheduled = await service.create(9, {
      name: 'No schedule',
      startDate: '2027-03-01',
      initialUnit: {
        label: 'Primary',
        model: {
          base: { ...DEFAULT_INPUTS, atp: 3000, usedHours: 120, availableHours: 160 },
          throughputSource: 'hours',
        },
      },
    })
    const flat = await service.project(9, unscheduled.slug, 12)
    const flatJune = flat.units[0]!.baselineSim.series.find(
      (p) => p.year === 2027 && p.monthOfYear === 6,
    )
    expect(juneBase!.util).toBeCloseTo(flatJune!.util, 5)
  })

  it('refuses working-state writers on an active plan without a draft', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Locked',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    plan!.status = 'active'
    await ds.getRepository(VcpPlan).save(plan!)

    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.createUnit
    >[0]

    await expect(service.patch(42, detail.slug, { projectionMonths: 24 })).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })
    await expect(service.createGroup(42, detail.slug, { name: 'G' })).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })
    await expect(
      service.createUnit(principal, detail.slug, { label: 'West' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
    await expect(
      service.refreshFromActuals(principal, detail.slug, { actualsHorizon: 'T12' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })

    const amended = await service.startDraftRevision(42, detail.slug)
    expect(amended.draftRevisionNumber).toBeGreaterThan(0)
    await expect(
      service.refreshFromActuals(principal, detail.slug, { actualsHorizon: 'T12' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
    const after = await service.createUnit(principal, detail.slug, { label: 'Added on draft' })
    expect(after.units.some((u) => u.label === 'Added on draft')).toBe(true)
  })

  it('still refuses refresh-from-actuals after a plan is activated', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'No refresh',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.refreshFromActuals
    >[0]
    await expect(
      service.refreshFromActuals(principal, detail.slug, { actualsHorizon: 'T12' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
  })

  it('keeps the published revision publishedAt when frozen months are rewritten', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Keep publishedAt',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    const before = await ds.getRepository(VcpPlanRevision).findOne({
      where: { planId: plan!.id, revisionNumber: 1 },
    })
    const publishedAt = before!.publishedAt
    const projected = await service.project(42, detail.slug)
    await ds.transaction(async (manager) => {
      await service.refreezeKeepingPublishedAt(manager as never, plan!, 1, projected)
    })
    const after = await ds.getRepository(VcpPlanRevision).findOne({
      where: { planId: plan!.id, revisionNumber: 1 },
    })
    expect(after!.publishedAt).toEqual(publishedAt)
    expect(after!.status).toBe('published')
  })

  it('activate freezes the stored horizon and later working edits do not change the published revision', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Freeze me',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    const activated = await service.setStatus(42, detail.slug, 'active')
    expect(activated.revisionNumber).toBe(1)
    expect(activated.detail.publishedRevisionNumber).toBe(1)

    const frozen = await service.getRevision(42, detail.slug, 1)
    expect(frozen.projectionMonths).toBe(12)
    expect(frozen.units[0]!.sim.series).toHaveLength(12)
    const firstRev = frozen.units[0]!.sim.cumRev

    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.patchUnit
    >[0]
    await service.startDraftRevision(42, detail.slug)
    await service.patchUnit(principal, detail.slug, detail.units[0]!.slug, {
      model: {
        ...makeModel(9999),
        activeScenarioId: 'goal',
        scenarios: [{ id: 'goal', name: 'Goal', color: '#047857', vals: { atp: 9999 } }],
      },
    })
    const stillFrozen = await service.getRevision(42, detail.slug, 1)
    expect(stillFrozen.units[0]!.sim.cumRev).toBe(firstRev)
    expect(stillFrozen.units[0]!.sim.series).toHaveLength(12)
  })

  it('refuses a monthly schedule on an operating-unit bind and accepts one on an unbound unit', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'OU grain',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.patchUnit
    >[0]
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    const unit = await ds.getRepository(VcpPlanUnit).findOne({
      where: { slug: detail.units[0]!.slug, planId: plan!.id },
    })
    unit!.operatingUnitId = 9
    unit!.targetOrgId = 42
    unit!.scopeKey = 'org:42:ou:9'
    await ds.getRepository(VcpPlanUnit).save(unit!)
    await expect(
      service.patchUnit(principal, detail.slug, detail.units[0]!.slug, {
        model: {
          ...makeModel(3000),
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: {},
              monthly: { '2027-06': { drivers: { availNew: 10 } } },
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ name: 'VcpPlanValidationError' })

    const unbound = await service.create(42, {
      name: 'Virtual',
      startDate: '2027-03-01',
      initialUnit: {
        label: 'Model',
        model: {
          ...makeModel(3000),
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: {},
              monthly: { '2027-06': { drivers: { availNew: 10 } } },
            },
          ],
        },
      },
    })
    expect(unbound.units[0]!.model.scenarios?.[0]?.monthly?.['2027-06']).toBeDefined()
  })

  it('refuses every working-state writer after activate without a draft', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'All writers',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.createGroup(42, detail.slug, { name: 'West' })
    const withGroup = await service.getDetail(42, detail.slug)
    const groupSlug = withGroup.groups[0]!.slug
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')

    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.createUnit
    >[0]
    await expect(service.patch(42, detail.slug, { startDate: '2027-04-01' })).rejects.toMatchObject(
      {
        name: 'VcpPlanConflictError',
      },
    )
    await expect(service.createGroup(42, detail.slug, { name: 'East' })).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })
    await expect(
      service.patchGroup(42, detail.slug, groupSlug, { name: 'West 2' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
    await expect(service.deleteGroup(42, detail.slug, groupSlug)).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })
    await expect(
      service.createUnit(principal, detail.slug, { label: 'South' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
    await expect(
      service.patchUnit(principal, detail.slug, detail.units[0]!.slug, { label: 'Renamed' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
    await expect(service.deleteUnit(42, detail.slug, detail.units[0]!.slug)).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })
    await expect(
      service.refreshFromActuals(principal, detail.slug, { actualsHorizon: 'T12' }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
  })

  it('allows two active plans to share a start month (no uniqueness)', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const a = await service.create(42, {
      name: 'North A',
      startDate: '2027-01-01',
      initialUnit: { label: 'North', model: makeModel(3000) },
    })
    const b = await service.create(42, {
      name: 'North B',
      startDate: '2027-01-01',
      initialUnit: { label: 'North', model: makeModel(3100) },
    })
    await service.setStatus(42, a.slug, 'approved')
    await service.setStatus(42, b.slug, 'approved')
    await service.setStatus(42, a.slug, 'active')
    await service.setStatus(42, b.slug, 'active')
    const listed = await service.list(42)
    expect(listed.plans.filter((p) => p.status === 'active')).toHaveLength(2)
  })

  it('keeps frozen site identity after the live unit is soft-deleted', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Departed',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'North Clinic', model: makeModel(3000) },
    })
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    const unit = await ds.getRepository(VcpPlanUnit).findOne({
      where: { slug: detail.units[0]!.slug, planId: plan!.id },
    })
    unit!.scopeKey = 'org:42:loc:9'
    unit!.locationId = 9
    await ds.getRepository(VcpPlanUnit).save(unit!)
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')

    await service.startDraftRevision(42, detail.slug)
    await service.deleteUnit(42, detail.slug, detail.units[0]!.slug)
    const frozen = await service.getRevision(42, detail.slug, 1)
    expect(frozen.units[0]!.unitSlug).toBe(detail.units[0]!.slug)
    expect(frozen.units[0]!.label).toBe('North Clinic')
    const rows = await ds.getRepository(VcpPlanFrozenMonth).find({
      where: { planId: plan!.id, revisionNumber: 1 },
    })
    expect(rows[0]!.scopeKey).toBe('org:42:loc:9')
    expect(rows[0]!.label).toBe('North Clinic')
  })

  it('getRevision and project share rollup keys; activate freezes stored horizon not the view window', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Horizon',
      startDate: '2027-03-01',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    const view = await service.project(42, detail.slug, 12)
    expect(view.projectionMonths).toBe(12)
    expect(view.units[0]!.sim.series).toHaveLength(12)
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const frozen = await service.getRevision(42, detail.slug, 1)
    expect(frozen.projectionMonths).toBe(36)
    expect(frozen.units[0]!.sim.series).toHaveLength(36)
    expect(Object.keys(frozen.planTotal).sort()).toEqual(Object.keys(view.planTotal).sort())
    expect(Object.keys(frozen.planBaseline).sort()).toEqual(Object.keys(view.planBaseline).sort())
  })

  it('discard restores the working model and leaves the published freeze unchanged', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Discard me',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const frozen = await service.getRevision(42, detail.slug, 1)
    const firstRev = frozen.units[0]!.sim.cumRev

    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.patchUnit
    >[0]
    await service.startDraftRevision(42, detail.slug)
    await service.patchUnit(principal, detail.slug, detail.units[0]!.slug, {
      model: makeModel(9999),
    })
    const during = await service.getDetail(42, detail.slug)
    expect(during.units[0]!.model.base.atp).toBe(9999)
    await service.discardDraftRevision(42, detail.slug)
    const after = await service.getDetail(42, detail.slug)
    expect(after.draftRevisionNumber).toBeNull()
    expect(after.units[0]!.model.base.atp).toBe(3000)
    const stillFrozen = await service.getRevision(42, detail.slug, 1)
    expect(stillFrozen.units[0]!.sim.cumRev).toBe(firstRev)
  })

  it('keeps both scenario schedules when switching the active scenario', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'A/B',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary' },
    })
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    const unit = await ds.getRepository(VcpPlanUnit).findOne({
      where: { slug: detail.units[0]!.slug, planId: plan!.id },
    })
    unit!.scopeKey = 'org:42:unattributed'
    unit!.targetOrgId = 42
    unit!.model = {
      base: { ...DEFAULT_INPUTS, atp: 3000, usedHours: 120, availableHours: 160 },
      throughputSource: 'hours',
      activeScenarioId: 'a',
      scenarios: [
        {
          id: 'a',
          name: 'A',
          color: '#047857',
          vals: {},
          monthly: { '2027-06': { drivers: { availableHours: 80 } } },
        },
        {
          id: 'b',
          name: 'B',
          color: '#1d4ed8',
          vals: {},
          monthly: { '2027-07': { drivers: { availableHours: 40 } } },
        },
      ],
    }
    await ds.getRepository(VcpPlanUnit).save(unit!)
    const aProj = await service.project(42, detail.slug, 12)
    unit!.model = { ...unit!.model, activeScenarioId: 'b' }
    await ds.getRepository(VcpPlanUnit).save(unit!)
    const bProj = await service.project(42, detail.slug, 12)
    expect(aProj.units[0]!.sim.series.find((p) => p.monthOfYear === 6)).toBeDefined()
    expect(bProj.units[0]!.sim.series.find((p) => p.monthOfYear === 7)).toBeDefined()
    const reloaded = await service.getDetail(42, detail.slug)
    expect(reloaded.units[0]!.model.scenarios?.map((s) => Object.keys(s.monthly ?? {}))).toEqual([
      ['2027-06'],
      ['2027-07'],
    ])
  })

  it('refuses completed-month edits after activate, including inside a draft', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Completed lock',
      startDate: '2026-01-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.patchUnit
    >[0]
    await service.startDraftRevision(42, detail.slug)
    await expect(
      service.patchUnit(principal, detail.slug, detail.units[0]!.slug, {
        model: {
          ...makeModel(3000),
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: {},
              monthly: { '2026-01': { outputs: { revenuePriv: 1 } } },
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
  })

  it('refuses a second draft and refuses amend on a closed plan', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'One draft',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    await service.startDraftRevision(42, detail.slug)
    await expect(service.startDraftRevision(42, detail.slug)).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })

    const closed = await service.create(42, {
      name: 'Closed',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    const row = await ds.getRepository(VcpPlan).findOne({
      where: { slug: closed.slug, orgId: 42 },
    })
    row!.status = 'closed'
    await ds.getRepository(VcpPlan).save(row!)
    await expect(service.startDraftRevision(42, closed.slug)).rejects.toMatchObject({
      name: 'VcpPlanConflictError',
    })
  })

  it('returns an empty projection for a revision with no freeze rows', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Empty rev',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    const frozen = await ds.getRepository(VcpPlanFrozenMonth).find({
      where: { planId: plan!.id, revisionNumber: 1 },
    })
    for (const row of frozen) row.deactivatedAt = new Date()
    const empty = await service.getRevision(42, detail.slug, 1)
    expect(empty.units).toEqual([])
    expect(empty.planTotal.unitCount).toBe(0)
    expect(empty.leverRankingUnavailable).toBe(true)
  })

  it('assumes a start month instead of returning an empty projection', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Legacy',
      startDate: '2026-01-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    const january = await service.project(42, detail.slug, 12)
    expect(january.needsStartMonth).not.toBe(true)
    expect(january.units).toHaveLength(1)
    expect(january.units[0]?.sim.series[0]).toMatchObject({ year: 2026, monthOfYear: 1 })

    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    plan!.startDate = null
    await ds.getRepository(VcpPlan).save(plan!)
    const beforeProject = plan!.updatedAt
    const missing = await service.project(42, detail.slug, 12)
    expect(plan!.startDate).toBeNull()
    expect(plan!.updatedAt).toBe(beforeProject)
    expect(missing.needsStartMonth).not.toBe(true)
    expect(missing.units).toHaveLength(1)
    const assumed = startDateFromPlanMonth(currentPlanMonth())
    expect(missing.units[0]?.sim.series[0]).toMatchObject({
      year: currentPlanMonth().year,
      monthOfYear: currentPlanMonth().month,
    })

    const filled = await service.getDetail(42, detail.slug)
    expect(filled.startDate).toBe(assumed)
    const persistedAt = plan!.updatedAt
    expect(persistedAt).not.toBe(beforeProject)
    await service.getDetail(42, detail.slug)
    expect(plan!.updatedAt).toBe(persistedAt)

    plan!.startDate = '2027-03-15'
    await ds.getRepository(VcpPlan).save(plan!)
    const beforeInvalid = plan!.updatedAt
    const invalid = await service.project(42, detail.slug, 12)
    expect(plan!.startDate).toBe('2027-03-15')
    expect(plan!.updatedAt).toBe(beforeInvalid)
    expect(invalid.units[0]?.sim.series[0]).toMatchObject({ year: 2027, monthOfYear: 3 })
    const corrected = await service.getDetail(42, detail.slug)
    expect(corrected.startDate).toBe('2027-03-01')
  })

  it('does not rewrite a frozen plan start month on read', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Frozen',
      startDate: '2026-01-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    plan!.startDate = null
    const endDate = plan!.endDate
    await ds.getRepository(VcpPlan).save(plan!)
    const stamp = plan!.updatedAt
    await service.getDetail(42, detail.slug)
    expect(plan!.startDate).toBeNull()
    expect(plan!.endDate).toBe(endDate)
    expect(plan!.updatedAt).toBe(stamp)
    await service.getDetail(42, detail.slug)
    expect(plan!.updatedAt).toBe(stamp)

    plan!.startDate = '2027-03-15'
    await ds.getRepository(VcpPlan).save(plan!)
    const midMonthStamp = plan!.updatedAt
    await service.getDetail(42, detail.slug)
    expect(plan!.startDate).toBe('2027-03-15')
    expect(plan!.updatedAt).toBe(midMonthStamp)
  })

  it('persists a hydrated January date as January and leaves a second read unchanged', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'January',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    plan!.startDate = new Date('2026-01-01T00:00:00.000Z') as unknown as string
    await ds.getRepository(VcpPlan).save(plan!)
    const filled = await service.getDetail(42, detail.slug)
    expect(filled.startDate).toBe('2026-01-01')
    expect(plan!.startDate).toBe('2026-01-01')
    const stamp = plan!.updatedAt
    const again = await service.getDetail(42, detail.slug)
    expect(again.startDate).toBe('2026-01-01')
    expect(plan!.startDate).toBe('2026-01-01')
    expect(plan!.updatedAt).toBe(stamp)

    plan!.startDate = '2025-12-31'
    await ds.getRepository(VcpPlan).save(plan!)
    const shifted = await service.getDetail(42, detail.slug)
    expect(shifted.startDate).toBe('2026-01-01')
    expect(plan!.startDate).toBe('2026-01-01')
  })

  it('still corrects a frozen plan start month when a draft revision is open', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Amended',
      startDate: '2026-01-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    await service.startDraftRevision(42, detail.slug)
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    plan!.startDate = '2027-03-15'
    await ds.getRepository(VcpPlan).save(plan!)
    const corrected = await service.getDetail(42, detail.slug)
    expect(corrected.startDate).toBe('2027-03-01')
    expect(plan!.startDate).toBe('2027-03-01')
  })

  it('stores freeze revenue in cents and omits patient-level keys', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Freeze cents',
      startDate: '2027-03-01',
      projectionMonths: 12,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    const plan = await ds.getRepository(VcpPlan).findOne({
      where: { slug: detail.slug, orgId: 42 },
    })
    const rows = await ds.getRepository(VcpPlanFrozenMonth).find({
      where: { planId: plan!.id, revisionNumber: 1 },
    })
    expect(rows.length).toBeGreaterThan(0)
    const blob = JSON.stringify(rows.map((r) => r.payload))
    expect(blob).not.toMatch(/patient/i)
    expect(blob).not.toMatch(/ssn/i)
    expect(blob).not.toMatch(/email/i)
    const stored = rows[0]!.payload.outputs
    const published = await service.getRevision(42, detail.slug, 1)
    const publicOut = published.units[0]!.sim.series[0]!.committed!
    expect(centsToDollars(stored.revenuePriv)).toBe(publicOut.revenuePriv)
    expect(centsToDollars(stored.revenueTpa)).toBe(publicOut.revenueTpa)
    expect(stored.revenuePriv + stored.revenueTpa).toBeGreaterThan(
      publicOut.revenuePriv + publicOut.revenueTpa,
    )
  })

  it('refuses a draft endMonth earlier than the current month', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Retro close',
      startDate: '2026-01-01',
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    await service.setStatus(42, detail.slug, 'approved')
    await service.setStatus(42, detail.slug, 'active')
    await service.startDraftRevision(42, detail.slug)
    const principal = { effectiveOrgId: 42, isAdmin: false } as Parameters<
      typeof service.patchUnit
    >[0]
    await expect(
      service.patchUnit(principal, detail.slug, detail.units[0]!.slug, {
        model: {
          ...makeModel(3000),
          activeScenarioId: 'goal',
          scenarios: [
            {
              id: 'goal',
              name: 'Goal',
              color: '#047857',
              vals: {},
              endMonth: { year: 2020, month: 1 },
            },
          ],
        },
      }),
    ).rejects.toMatchObject({ name: 'VcpPlanConflictError' })
  })

  it('carries non-zero capacity scalars through project()', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Scalars',
      startDate: '2027-03-01',
      initialUnit: {
        label: 'Primary',
        model: {
          base: { ...DEFAULT_INPUTS, availNew: 20, usedHours: 120, availableHours: 160 },
        },
      },
    })
    const proj = await service.project(42, detail.slug, 12)
    expect(proj.units[0]!.sim.availNewResolved).toBeGreaterThan(0)
    expect(proj.units[0]!.sim.usedHoursResolved).toBeGreaterThan(0)
  })

  it('soft-deletes a group and every group and site under it', async () => {
    const { ds, units, groups, plans } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const principal = {
      effectiveOrgId: 42,
      isAdmin: false,
    } as Parameters<typeof service.createUnit>[0]
    const detail = await service.create(42, {
      name: 'Tree',
      startDate: '2027-03-01',
      initialUnit: { label: 'Sibling' },
    })
    const withParent = await service.createGroup(42, detail.slug, { name: 'Parent' })
    const parentSlug = withParent.groups.find((g) => g.name === 'Parent')!.slug
    const withChild = await service.createGroup(42, detail.slug, {
      name: 'Child',
      parentGroupSlug: parentSlug,
    })
    const childSlug = withChild.groups.find((g) => g.name === 'Child')!.slug
    await service.createUnit(principal, detail.slug, {
      label: 'On parent',
      groupSlug: parentSlug,
    })
    await service.createUnit(principal, detail.slug, {
      label: 'On child',
      groupSlug: childSlug,
    })
    const onParent = units.find((u) => u.label === 'On parent')!
    const onChild = units.find((u) => u.label === 'On child')!
    onParent.scopeKey = 'org:42:loc:1'
    onChild.scopeKey = 'org:42:loc:2'
    const plan = plans.find((p) => p.slug === detail.slug)!
    plan.updatedAt = new Date('2020-01-01T00:00:00.000Z')

    const after = await service.deleteGroup(42, detail.slug, parentSlug)

    expect(after.groups.map((g) => g.name)).toEqual([])
    expect(after.units.map((u) => u.label)).toEqual(['Sibling'])
    expect(groups.find((g) => g.slug === parentSlug)!.deactivatedAt).not.toBeNull()
    expect(groups.find((g) => g.slug === childSlug)!.deactivatedAt).not.toBeNull()
    expect(onParent.deactivatedAt).not.toBeNull()
    expect(onChild.deactivatedAt).not.toBeNull()
    expect(onParent.scopeKey).toBeNull()
    expect(onChild.scopeKey).toBeNull()
    expect(units.find((u) => u.label === 'Sibling')!.deactivatedAt).toBeNull()
    expect(new Date(after.updatedAt).getTime()).toBeGreaterThan(
      new Date('2020-01-01T00:00:00.000Z').getTime(),
    )
  })

  it('leaves the ancestor and its other child when a middle group is removed', async () => {
    const { ds, units } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const principal = {
      effectiveOrgId: 42,
      isAdmin: false,
    } as Parameters<typeof service.createUnit>[0]
    const detail = await service.create(42, {
      name: 'Middle',
      startDate: '2027-03-01',
    })
    const withAncestor = await service.createGroup(42, detail.slug, { name: 'Ancestor' })
    const ancestorSlug = withAncestor.groups.find((g) => g.name === 'Ancestor')!.slug
    const withMiddle = await service.createGroup(42, detail.slug, {
      name: 'Middle',
      parentGroupSlug: ancestorSlug,
    })
    const middleSlug = withMiddle.groups.find((g) => g.name === 'Middle')!.slug
    await service.createGroup(42, detail.slug, {
      name: 'Other',
      parentGroupSlug: ancestorSlug,
    })
    await service.createUnit(principal, detail.slug, {
      label: 'Under middle',
      groupSlug: middleSlug,
    })

    const after = await service.deleteGroup(42, detail.slug, middleSlug)

    expect(after.groups.map((g) => g.name).sort()).toEqual(['Ancestor', 'Other'])
    expect(after.units).toEqual([])
    expect(units.find((u) => u.label === 'Under middle')!.deactivatedAt).not.toBeNull()
    expect(units.find((u) => u.label === 'Under middle')!.scopeKey).toBeNull()
  })

  it('seeds a from-actuals site at zero until refresh replaces the baseline', async () => {
    const { ds } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const principal = {
      effectiveOrgId: 42,
      isAdmin: false,
    } as Parameters<typeof service.createUnit>[0]
    const detail = await service.create(42, {
      name: 'Actuals',
      kind: 'planner',
      startDate: '2027-03-01',
    })
    const after = await service.createUnit(principal, detail.slug, { label: 'Beaverton' })
    expect(after.units[0]!.model.base.atp).toBe(0)
    expect(after.units[0]!.model.base.availNew).toBe(0)
    expect(after.units[0]!.model.base.activeDatabase).toBe(0)
  })

  it('bumps plan.updatedAt when a site is removed so projections refetch', async () => {
    const { ds, plans, units } = makeMemoryDataSource()
    const service = createVcpPlanService(ds)
    const detail = await service.create(42, {
      name: 'Site',
      startDate: '2027-03-01',
      initialUnit: { label: 'Primary' },
    })
    const plan = plans.find((p) => p.slug === detail.slug)!
    plan.updatedAt = new Date('2020-01-01T00:00:00.000Z')
    const unit = units.find((u) => u.label === 'Primary')!
    unit.scopeKey = 'org:42:loc:9'

    const after = await service.deleteUnit(42, detail.slug, detail.units[0]!.slug)

    expect(after.units).toEqual([])
    expect(unit.deactivatedAt).not.toBeNull()
    expect(unit.scopeKey).toBeNull()
    expect(new Date(after.updatedAt).getTime()).toBeGreaterThan(
      new Date('2020-01-01T00:00:00.000Z').getTime(),
    )
  })
})
