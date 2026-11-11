import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { Location } from '../../../entities/Location'
import { Org } from '../../../entities/Org'
import { VcpPlan } from '../../../entities/VcpPlan'
import { VcpPlanGroup } from '../../../entities/VcpPlanGroup'
import { VcpPlanUnit } from '../../../entities/VcpPlanUnit'
import { resolveOpsScopeOrgIds } from '../../operational/resolveOpsScope'
import {
  createVcpPlanService,
  VcpPlanNotFoundError,
  VcpPlanValidationError,
} from '../vcpPlanService'
import { PLAN_HYDRATION_VERSION } from '../vcpPlanHydrationVersion'
import {
  VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR,
  VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID,
  type ArchimedesInputs,
  type ArchimedesPlannerBreakoutNode,
  type ArchimedesPlannerBreakoutResponse,
  type VcpPlanUnitModel,
} from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'

const getBreakout = vi.fn()

vi.mock('../../operational/resolveOpsScope', () => ({
  resolveOpsScopeOrgIds: vi.fn(async (_ds: unknown, orgId: number) => [orgId]),
}))

vi.mock('../vcpPlannerBreakoutService', () => ({
  createVcpPlannerBreakoutService: () => ({ getBreakout }),
}))

type LocRow = { id: number; slug: string; orgId: number; deactivatedAt: Date | null }
type OrgRow = { id: number; slug: string; name: string; deactivatedAt: Date | null }

function makeDataSource(seed: {
  orgId: number
  orgSlug: string
  orgName?: string
  locations: LocRow[]
  extraOrgs?: OrgRow[]
}) {
  let nextId = 1
  const plans: VcpPlan[] = []
  const groups: VcpPlanGroup[] = []
  const units: VcpPlanUnit[] = []
  const orgs: OrgRow[] = [
    {
      id: seed.orgId,
      slug: seed.orgSlug,
      name: seed.orgName ?? 'Practice A',
      deactivatedAt: null,
    },
    ...(seed.extraOrgs ?? []),
  ]
  const locations = [...seed.locations]

  const repoFor = (entity: EntityTarget<unknown>) => {
    if (entity === VcpPlan) {
      return {
        create: (data: Partial<VcpPlan>) => Object.assign(new VcpPlan(), data),
        save: async (row: VcpPlan) => {
          if (!row.slug) row.slug = `plan_${nextId}`
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            plans.push(row)
          }
          return row
        },
        findOne: async (opts: { where: { slug?: string; orgId?: number; id?: number } }) => {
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
          let lockId: number | undefined
          const qb = {
            where(_sql: string, params: { planId?: number }) {
              if (params.planId != null) lockId = params.planId
              return qb
            },
            andWhere() {
              return qb
            },
            setLock() {
              return qb
            },
            async getOne() {
              return plans.find((p) => p.id === lockId && p.deactivatedAt == null) ?? null
            },
          }
          return qb
        },
      }
    }
    if (entity === VcpPlanGroup) {
      return {
        create: (data: Partial<VcpPlanGroup>) => Object.assign(new VcpPlanGroup(), data),
        save: async (row: VcpPlanGroup) => {
          if (!row.slug) row.slug = `group_${nextId}`
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            groups.push(row)
          }
          return row
        },
        find: async (opts: { where: { planId: number } }) =>
          groups.filter((g) => g.planId === opts.where.planId && g.deactivatedAt == null),
      }
    }
    if (entity === VcpPlanUnit) {
      return {
        create: (data: Partial<VcpPlanUnit>) => Object.assign(new VcpPlanUnit(), data),
        save: async (row: VcpPlanUnit) => {
          if (!row.slug) row.slug = `unit_${nextId}`
          if (row.id == null) {
            row.id = nextId++
            row.createdAt = new Date()
            row.updatedAt = new Date()
            row.deactivatedAt = row.deactivatedAt ?? null
            units.push(row)
          } else {
            const idx = units.findIndex((u) => u.id === row.id)
            if (idx >= 0) units[idx] = row
          }
          return row
        },
        find: async (opts: { where: { planId: number } }) =>
          units.filter((u) => u.planId === opts.where.planId && u.deactivatedAt == null),
        findOne: async (opts: {
          where: { planId: number; slug: string; deactivatedAt?: unknown }
        }) =>
          units.find(
            (u) =>
              u.planId === opts.where.planId &&
              u.slug === opts.where.slug &&
              u.deactivatedAt == null,
          ) ?? null,
        createQueryBuilder: () => {
          let planId: number | undefined
          let scopeKey: string | undefined
          const qb = {
            where(_sql: string, params: { planId?: number; scopeKey?: string }) {
              planId = params.planId
              scopeKey = params.scopeKey
              return qb
            },
            andWhere() {
              return qb
            },
            async getOne() {
              return (
                units.find(
                  (u) => u.deactivatedAt == null && u.planId === planId && u.scopeKey === scopeKey,
                ) ?? null
              )
            },
          }
          return qb
        },
      }
    }
    if (entity === Org) {
      return {
        findOne: async (opts: {
          where: { id?: number; slug?: string; deactivatedAt?: unknown }
          select?: unknown
        }) => {
          const w = opts.where
          const row = orgs.find(
            (o) =>
              o.deactivatedAt == null &&
              (w.id == null || o.id === w.id) &&
              (w.slug == null || o.slug === w.slug),
          )
          return row != null ? { id: row.id, slug: row.slug, name: row.name } : null
        },
        find: async (opts: { where: { id?: unknown } }) => {
          const ids = Array.isArray((opts.where.id as { _value?: unknown[] })?._value)
            ? ((opts.where.id as { _value: unknown[] })._value as number[])
            : []
          return orgs
            .filter((o) => ids.includes(o.id))
            .map((o) => ({ id: o.id, slug: o.slug, name: o.name }))
        },
      }
    }
    if (entity === Location) {
      return {
        findOne: async (opts: {
          where: { id?: number; slug?: string; orgId?: number; deactivatedAt?: unknown }
          select?: unknown
        }) => {
          const w = opts.where
          const row = locations.find(
            (l) =>
              l.deactivatedAt == null &&
              (w.id == null || l.id === w.id) &&
              (w.slug == null || l.slug === w.slug) &&
              (w.orgId == null || l.orgId === w.orgId),
          )
          return row != null ? { id: row.id, orgId: row.orgId } : null
        },
        find: async (opts: { where: { id?: unknown } }) => {
          const ids = Array.isArray((opts.where.id as { _value?: unknown[] })?._value)
            ? ((opts.where.id as { _value: unknown[] })._value as number[])
            : []
          return locations
            .filter((l) => ids.includes(l.id))
            .map((l) => ({ id: l.id, slug: l.slug, name: `Loc ${l.id}` }))
        },
      }
    }
    return { find: async () => [], findOne: async () => null }
  }

  const em = {
    getRepository: (entity: EntityTarget<unknown>) => repoFor(entity),
    create: (entity: EntityTarget<unknown>, data: object) =>
      (repoFor(entity) as { create: (d: object) => object }).create(data),
    save: async (row: object) => {
      if (row instanceof VcpPlan) {
        return (repoFor(VcpPlan) as { save: (r: VcpPlan) => Promise<VcpPlan> }).save(row)
      }
      if (row instanceof VcpPlanGroup) {
        return (repoFor(VcpPlanGroup) as { save: (r: VcpPlanGroup) => Promise<VcpPlanGroup> }).save(
          row,
        )
      }
      if (row instanceof VcpPlanUnit) {
        return (repoFor(VcpPlanUnit) as { save: (r: VcpPlanUnit) => Promise<VcpPlanUnit> }).save(
          row,
        )
      }
      throw new Error('unexpected save')
    },
  }

  return {
    ds: {
      getRepository: (entity: EntityTarget<unknown>) => repoFor(entity),
      transaction: async <T>(fn: (manager: typeof em) => Promise<T>) => fn(em),
    } as unknown as DataSource,
    units,
    plans,
  }
}

const ORG_ID = 42
const ORG_SLUG = 'practice-a'
const principal = testPrincipal({
  userId: 1,
  orgId: ORG_ID,
  effectiveOrgId: ORG_ID,
})

const hydratedLoc: ArchimedesInputs = { ...DEFAULT_INPUTS, atp: 5000, availableHours: 140 }
const hydratedUnattributed: ArchimedesInputs = { ...DEFAULT_INPUTS, atp: 1200, availableHours: 0 }

function breakoutNode(
  partial: Pick<ArchimedesPlannerBreakoutNode, 'id' | 'kind' | 'name' | 'parentId' | 'slug'> & {
    hydratedBase: ArchimedesInputs
    locationCount?: number
  },
): ArchimedesPlannerBreakoutNode {
  return {
    locationCount: partial.locationCount ?? (partial.kind === 'location' ? 1 : 0),
    pulledKeys: [],
    calibration: { method: 'count', existingSeenRate: 1 },
    ...partial,
  }
}

function breakoutFixture(): ArchimedesPlannerBreakoutResponse {
  return {
    actualsHorizon: 'T12',
    periodStart: '2025-07-01',
    periodEnd: '2026-06-30',
    practiceOrgCount: 1,
    nodes: [
      breakoutNode({
        id: 'practice:practice-a',
        parentId: null,
        kind: 'practice',
        name: 'Practice A',
        slug: ORG_SLUG,
        hydratedBase: hydratedLoc,
        locationCount: 1,
      }),
      breakoutNode({
        id: 'loc:loc-a',
        parentId: 'practice:practice-a',
        kind: 'location',
        name: 'Location A',
        slug: 'loc-a',
        hydratedBase: hydratedLoc,
      }),
      breakoutNode({
        id: `unattributed:${ORG_SLUG}`,
        parentId: 'practice:practice-a',
        kind: 'unattributed',
        name: 'Unattributed',
        slug: null,
        hydratedBase: hydratedUnattributed,
      }),
    ],
  }
}

describe('VcpPlanService createFromBreakout', () => {
  beforeEach(() => {
    getBreakout.mockReset()
    vi.mocked(resolveOpsScopeOrgIds).mockImplementation(async (_ds, orgId) => [orgId])
  })

  it('creates planner plan with location and unattributed units', async () => {
    getBreakout.mockResolvedValue(breakoutFixture())
    const { ds } = makeDataSource({
      orgId: ORG_ID,
      orgSlug: ORG_SLUG,
      locations: [{ id: 101, slug: 'loc-a', orgId: ORG_ID, deactivatedAt: null }],
    })
    const service = createVcpPlanService(ds)

    const detail = await service.createFromBreakout(principal, {
      name: 'From actuals',
      actualsHorizon: 'T12',
      startDate: '2027-03-01',
      projectionMonths: 36,
    })

    expect(detail.kind).toBe('planner')
    expect(detail.groups.some((g) => g.name === 'Practice A')).toBe(true)
    const locUnit = detail.units.find((u) => u.locationSlug === 'loc-a')
    expect(locUnit).toBeDefined()
    expect(locUnit!.model.base.atp).toBe(5000)
    const maxScenario = locUnit!.model.scenarios?.find(
      (s) => s.id === VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID,
    )
    expect(maxScenario).toBeDefined()
    expect(maxScenario!.id).not.toBe('max')
    expect(maxScenario!.color).toBe(VCP_PLAN_MAX_UTILIZATION_SCENARIO_COLOR)
    expect(maxScenario!.vals.usedHours).toBe(140)

    const unattributedUnit = detail.units.find((u) => u.unattributed)
    expect(unattributedUnit).toBeDefined()
    expect(unattributedUnit!.scopeKey).toBe(`org:${ORG_ID}:unattributed`)
    expect(unattributedUnit!.locationId).toBeNull()
    expect(unattributedUnit!.model.base.atp).toBe(1200)
  })

  it('422 when breakout has no location or unattributed leaves', async () => {
    getBreakout.mockResolvedValue({
      actualsHorizon: 'T12',
      periodStart: '2025-07-01',
      periodEnd: '2026-06-30',
      practiceOrgCount: 1,
      nodes: [
        breakoutNode({
          id: 'practice:practice-a',
          parentId: null,
          kind: 'practice',
          name: 'Practice A',
          slug: ORG_SLUG,
          hydratedBase: hydratedLoc,
        }),
      ],
    })
    const { ds } = makeDataSource({
      orgId: ORG_ID,
      orgSlug: ORG_SLUG,
      locations: [],
    })
    const service = createVcpPlanService(ds)

    await expect(
      service.createFromBreakout(principal, {
        name: 'Empty breakout',
        actualsHorizon: 'T12',
        startDate: '2027-03-01',
      }),
    ).rejects.toBeInstanceOf(VcpPlanValidationError)
  })

  it('binds child-practice locations from a Network hat without CrossOrg full', async () => {
    const networkId = 10
    const practiceId = 42
    vi.mocked(resolveOpsScopeOrgIds).mockResolvedValue([networkId, practiceId])
    getBreakout.mockResolvedValue(breakoutFixture())
    const networkPrincipal = testPrincipal({
      userId: 1,
      orgId: networkId,
      effectiveOrgId: networkId,
      isAdmin: false,
    })
    const { ds } = makeDataSource({
      orgId: networkId,
      orgSlug: 'acme-network',
      orgName: 'Acme Network',
      extraOrgs: [{ id: practiceId, slug: ORG_SLUG, name: 'Practice A', deactivatedAt: null }],
      locations: [{ id: 101, slug: 'loc-a', orgId: practiceId, deactivatedAt: null }],
    })
    const service = createVcpPlanService(ds)

    const detail = await service.createFromBreakout(networkPrincipal, {
      name: 'Network from actuals',
      actualsHorizon: 'T12',
      startDate: '2027-03-01',
    })

    expect(detail.kind).toBe('planner')
    const planRow = await ds.getRepository(VcpPlan).findOne({ where: { slug: detail.slug } })
    expect(planRow?.orgId).toBe(networkId)
    const locUnit = detail.units.find((u) => u.locationSlug === 'loc-a')
    expect(locUnit).toBeDefined()
    expect(locUnit!.targetOrgId).toBe(practiceId)
    expect(
      detail.units.some((u) => u.unattributed && u.scopeKey === `org:${practiceId}:unattributed`),
    ).toBe(true)
  })

  it('saves a support-service client that operational scope still contains', async () => {
    const ssId = 8
    const practiceId = 42
    vi.mocked(resolveOpsScopeOrgIds).mockResolvedValue([ssId, practiceId])
    getBreakout.mockResolvedValue(breakoutFixture())
    const ssPrincipal = testPrincipal({
      userId: 2,
      orgId: ssId,
      effectiveOrgId: ssId,
      isAdmin: false,
    })
    const { ds } = makeDataSource({
      orgId: ssId,
      orgSlug: 'acme-ss',
      orgName: 'Acme SS',
      extraOrgs: [{ id: practiceId, slug: ORG_SLUG, name: 'Practice A', deactivatedAt: null }],
      locations: [{ id: 101, slug: 'loc-a', orgId: practiceId, deactivatedAt: null }],
    })
    const service = createVcpPlanService(ds)

    const detail = await service.createFromBreakout(ssPrincipal, {
      name: 'SS from actuals',
      actualsHorizon: 'T12',
      startDate: '2027-03-01',
    })

    expect(
      detail.units.some((u) => u.targetOrgId === practiceId && u.locationSlug === 'loc-a'),
    ).toBe(true)
  })

  it('skips breakout leaves outside operational scope instead of 403ing', async () => {
    const networkId = 10
    const practiceId = 42
    const orphanId = 99
    vi.mocked(resolveOpsScopeOrgIds).mockResolvedValue([networkId, practiceId])
    getBreakout.mockResolvedValue({
      actualsHorizon: 'T12',
      periodStart: '2025-07-01',
      periodEnd: '2026-06-30',
      practiceOrgCount: 2,
      nodes: [
        ...breakoutFixture().nodes,
        breakoutNode({
          id: 'practice:orphan',
          parentId: null,
          kind: 'practice',
          name: 'Orphan Practice',
          slug: 'orphan',
          hydratedBase: hydratedLoc,
          locationCount: 1,
        }),
        breakoutNode({
          id: 'loc:loc-orphan',
          parentId: 'practice:orphan',
          kind: 'location',
          name: 'Orphan Site',
          slug: 'loc-orphan',
          hydratedBase: hydratedLoc,
        }),
        breakoutNode({
          id: 'unattributed:orphan',
          parentId: 'practice:orphan',
          kind: 'unattributed',
          name: 'Unattributed',
          slug: null,
          hydratedBase: hydratedUnattributed,
        }),
      ],
    })
    const networkPrincipal = testPrincipal({
      userId: 1,
      orgId: networkId,
      effectiveOrgId: networkId,
      isAdmin: false,
    })
    const { ds } = makeDataSource({
      orgId: networkId,
      orgSlug: 'acme-network',
      orgName: 'Acme Network',
      extraOrgs: [
        { id: practiceId, slug: ORG_SLUG, name: 'Practice A', deactivatedAt: null },
        { id: orphanId, slug: 'orphan', name: 'Orphan Practice', deactivatedAt: null },
      ],
      locations: [
        { id: 101, slug: 'loc-a', orgId: practiceId, deactivatedAt: null },
        { id: 202, slug: 'loc-orphan', orgId: orphanId, deactivatedAt: null },
      ],
    })
    const service = createVcpPlanService(ds)

    const detail = await service.createFromBreakout(networkPrincipal, {
      name: 'Skip orphans',
      actualsHorizon: 'T12',
      startDate: '2027-03-01',
    })

    expect(detail.units.some((u) => u.locationSlug === 'loc-a')).toBe(true)
    expect(detail.units.some((u) => u.locationSlug === 'loc-orphan')).toBe(false)
    expect(
      detail.units.some((u) => u.unattributed && u.scopeKey === `org:${orphanId}:unattributed`),
    ).toBe(false)
    expect(detail.groups.some((g) => g.name === 'Practice A')).toBe(true)
    expect(detail.groups.some((g) => g.name === 'Orphan Practice')).toBe(false)
  })

  it('422 when every breakout leaf is outside operational scope', async () => {
    const networkId = 10
    vi.mocked(resolveOpsScopeOrgIds).mockResolvedValue([networkId])
    getBreakout.mockResolvedValue(breakoutFixture())
    const networkPrincipal = testPrincipal({
      userId: 1,
      orgId: networkId,
      effectiveOrgId: networkId,
    })
    const { ds } = makeDataSource({
      orgId: networkId,
      orgSlug: 'acme-network',
      extraOrgs: [{ id: ORG_ID, slug: ORG_SLUG, name: 'Practice A', deactivatedAt: null }],
      locations: [{ id: 101, slug: 'loc-a', orgId: ORG_ID, deactivatedAt: null }],
    })
    const service = createVcpPlanService(ds)

    await expect(
      service.createFromBreakout(networkPrincipal, {
        name: 'None in scope',
        actualsHorizon: 'T12',
        startDate: '2027-03-01',
      }),
    ).rejects.toBeInstanceOf(VcpPlanValidationError)
  })
})

describe('VcpPlanService refreshFromActuals', () => {
  beforeEach(() => {
    getBreakout.mockReset()
    vi.mocked(resolveOpsScopeOrgIds).mockImplementation(async (_ds, orgId) => [orgId])
  })

  it('404 for calculator kind', async () => {
    getBreakout.mockResolvedValue(breakoutFixture())
    const { ds } = makeDataSource({
      orgId: ORG_ID,
      orgSlug: ORG_SLUG,
      locations: [{ id: 101, slug: 'loc-a', orgId: ORG_ID, deactivatedAt: null }],
    })
    const service = createVcpPlanService(ds)
    const created = await service.create(ORG_ID, {
      name: 'Calc',
      kind: 'calculator',
      startDate: '2027-03-01',
      projectionMonths: 36,
    })

    await expect(
      service.refreshFromActuals(principal, created.slug, { actualsHorizon: 'T12' }),
    ).rejects.toBeInstanceOf(VcpPlanNotFoundError)
  })

  it('overwrites model.base and max-utilization usedHours without adding units', async () => {
    getBreakout.mockResolvedValue(breakoutFixture())
    const { ds, units } = makeDataSource({
      orgId: ORG_ID,
      orgSlug: ORG_SLUG,
      locations: [{ id: 101, slug: 'loc-a', orgId: ORG_ID, deactivatedAt: null }],
    })
    const service = createVcpPlanService(ds)
    const created = await service.createFromBreakout(principal, {
      name: 'Refresh me',
      actualsHorizon: 'T12',
      startDate: '2027-03-01',
    })
    const unitCountBefore = created.units.length

    const updatedBreakout = breakoutFixture()
    updatedBreakout.nodes = updatedBreakout.nodes.map((n) =>
      n.kind === 'location'
        ? { ...n, hydratedBase: { ...hydratedLoc, atp: 9000, availableHours: 150 } }
        : n.kind === 'unattributed'
          ? { ...n, hydratedBase: { ...hydratedUnattributed, atp: 2400 } }
          : n,
    )
    getBreakout.mockResolvedValue(updatedBreakout)

    const after = await service.refreshFromActuals(principal, created.slug, {
      actualsHorizon: 'T12',
    })

    expect(after.units).toHaveLength(unitCountBefore)
    const locUnit = after.units.find((u) => u.locationSlug === 'loc-a')
    expect(locUnit!.model.base.atp).toBe(9000)
    const maxScenario = locUnit!.model.scenarios?.find(
      (s) => s.id === VCP_PLAN_MAX_UTILIZATION_SCENARIO_ID,
    )
    expect(maxScenario!.vals.usedHours).toBe(150)
    const unattributedUnit = after.units.find((u) => u.unattributed)
    expect(unattributedUnit!.model.base.atp).toBe(2400)

    // Author scenario preserved when not max-utilization
    const custom = locUnit!.model.scenarios?.find((s) => s.id === 'custom')
    expect(custom).toBeUndefined()
    expect(units.length).toBe(unitCountBefore)
  })

  it('keeps authored overrides when the plan is already at the current version', async () => {
    const { service, stored, plans, slug } = await planWithAuthoredOverrides()
    expect(plans[0]?.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)

    await service.refreshFromActuals(principal, slug, { actualsHorizon: 'T12' })

    const authored = stored.model.scenarios?.find((scenario) => scenario.id === 'authored')
    expect(authored?.vals).toMatchObject({
      atp: 1,
      repurchaseRate: 9,
      declineRate: 4,
      declineIsAnnual: true,
      existingSeenRate: 3,
    })
    expect(authored?.monthly?.['2027-03']?.drivers).toEqual({
      atp: 2,
      repurchaseRate: 8,
      declineRate: 2,
    })
    expect(plans[0]?.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)
  })

  it('drops the four overrides when the plan is below the current version', async () => {
    const { service, stored, plans, slug } = await planWithAuthoredOverrides()
    plans[0]!.hydrationVersion = 0

    await service.refreshFromActuals(principal, slug, { actualsHorizon: 'T12' })

    const authored = stored.model.scenarios?.find((scenario) => scenario.id === 'authored')
    expect(authored?.vals).toEqual({ atp: 1 })
    expect(authored?.monthly?.['2027-03']?.drivers).toEqual({ atp: 2 })
    expect(plans[0]?.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)
  })
})

async function planWithAuthoredOverrides() {
  getBreakout.mockResolvedValue(breakoutFixture())
  const { ds, units, plans } = makeDataSource({
    orgId: ORG_ID,
    orgSlug: ORG_SLUG,
    locations: [{ id: 101, slug: 'loc-a', orgId: ORG_ID, deactivatedAt: null }],
  })
  const service = createVcpPlanService(ds)
  const created = await service.createFromBreakout(principal, {
    name: 'Refresh me',
    actualsHorizon: 'T12',
    startDate: '2027-03-01',
  })
  const stored = units.find((unit) => unit.locationId === 101)!
  stored.model = {
    ...stored.model,
    scenarios: [
      ...(stored.model.scenarios ?? []),
      {
        id: 'authored',
        name: 'Authored',
        color: '#112233',
        vals: {
          atp: 1,
          repurchaseRate: 9,
          declineRate: 4,
          declineIsAnnual: true,
          existingSeenRate: 3,
        },
        monthly: {
          '2027-03': { drivers: { atp: 2, repurchaseRate: 8, declineRate: 2 } },
        },
      } as NonNullable<VcpPlanUnitModel['scenarios']>[number],
    ],
  }
  return { service, stored, plans, slug: created.slug }
}
