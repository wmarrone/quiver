import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import type * as VcpPlanHydrationVersionModule from '../vcpPlanHydrationVersion'
import type * as VcpPlanServiceModule from '../vcpPlanService'

const hydrationVersion = vi.hoisted(() => ({ value: 1 }))

vi.mock('../vcpPlanHydrationVersion', () => ({
  get PLAN_HYDRATION_VERSION() {
    return hydrationVersion.value
  },
  ONE_TIME_REHYDRATE_VERSIONS: [1, 2],
}))

type BreakoutNode = {
  id: string
  hydratedBase: object
  pulledKeys: readonly string[]
}
const getBreakout = vi.fn(
  async (_orgId?: number): Promise<{ nodes: BreakoutNode[] }> => ({ nodes: [] }),
)
const resolvePracticeOrgs = vi.fn(async () => ({ orgIds: [9], orgSlugs: ['practice'] }))
const getDetail = vi.fn()
const lockPlanRow = vi.fn()
const project = vi.fn()
const refreezeKeepingPublishedAt = vi.fn(async () => 4)
vi.mock('../vcpPlannerBreakoutService', () => ({
  createVcpPlannerBreakoutService: () => ({ getBreakout }),
}))

vi.mock('../vcpOrgRollupService', () => ({
  createVcpOrgRollupService: () => ({ resolvePracticeOrgs }),
}))

vi.mock('../vcpPlanService', async () => {
  const actual = await vi.importActual<typeof VcpPlanServiceModule>('../vcpPlanService')
  return {
    createVcpPlanService: () => ({
      getDetail,
      lockPlanRow,
      project,
      refreezeKeepingPublishedAt,
    }),
    breakoutNodeIdForUnit: (unit: { locationSlug?: string | null }) =>
      unit.locationSlug != null ? `loc:${unit.locationSlug}` : null,
    refreshUnitModelBase: (model: object, hydratedBase: unknown) => ({
      ...model,
      base: hydratedBase,
    }),
    dropHydrationOverrides: actual.dropHydrationOverrides,
  }
})

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

import { appendAuditEvent } from '../../audit/AuditLogWriter'
import { rehydratePlannerPlans } from '../vcpPlanRehydrate'

const audit = vi.mocked(appendAuditEvent)
import { PLAN_HYDRATION_VERSION } from '../vcpPlanHydrationVersion'

function plan(status: 'draft' | 'active' = 'draft') {
  return {
    id: 1,
    slug: 'plan-a',
    orgId: 9,
    kind: 'planner',
    status,
    hydrationVersion: 0,
    deactivatedAt: null,
    publishedAt: null as Date | null,
    publishedRevisionNumber: status === 'active' ? 2 : null,
  }
}

function dataSource(opts: {
  plans?: unknown[]
  findThrows?: boolean
  location?: { orgId: number; deactivatedAt: Date | null } | null
  transaction?: ReturnType<typeof vi.fn>
}) {
  return {
    getRepository: (entity: { name: string }) => {
      if (opts.findThrows) {
        return {
          find: async () => {
            throw new Error('db')
          },
        }
      }
      if (entity.name === 'VcpPlan') {
        return { find: async () => opts.plans ?? [plan()], findOne: async () => null }
      }
      return { find: async () => [], findOne: async () => opts.location ?? null }
    },
    transaction: opts.transaction ?? vi.fn(),
  }
}

function em() {
  const planRow = { hydrationVersion: 0 }
  return {
    planRow,
    getRepository: () => ({
      find: async () => [],
      findOne: async () => planRow,
    }),
    save: async (row: unknown) => row,
  }
}

describe('rehydratePlannerPlans', () => {
  beforeEach(() => {
    hydrationVersion.value = 1
    getBreakout.mockReset()
    getBreakout.mockResolvedValue({ nodes: [] })
    resolvePracticeOrgs.mockReset()
    resolvePracticeOrgs.mockResolvedValue({ orgIds: [9], orgSlugs: ['practice'] })
    getDetail.mockReset()
    getDetail.mockResolvedValue({ units: [] })
    lockPlanRow.mockReset()
    project.mockReset()
    project.mockResolvedValue({ units: [] })
    refreezeKeepingPublishedAt.mockClear()
    audit.mockClear()
  })

  it('allows the one-time re-freeze only at hydration versions 1 and 2', async () => {
    const actual = await vi.importActual<typeof VcpPlanHydrationVersionModule>(
      '../vcpPlanHydrationVersion',
    )
    expect(actual.ONE_TIME_REHYDRATE_VERSIONS).toEqual([1, 2])
    expect([...actual.ONE_TIME_REHYDRATE_VERSIONS]).toContain(actual.PLAN_HYDRATION_VERSION)
  })

  it('skips a practice that did not finish precompute, including one never attempted', async () => {
    const counts = await rehydratePlannerPlans(dataSource({}) as never, {
      completedOrgIds: new Set(),
    })
    expect(counts).toMatchObject({ rehydrated: 0, failed: 0, skipped: 1, auditFailed: 0 })
    expect(getBreakout).not.toHaveBeenCalled()
    expect(getDetail).not.toHaveBeenCalled()
  })

  it('does not throw when listing plans fails', async () => {
    const counts = await rehydratePlannerPlans(dataSource({ findThrows: true }) as never, {
      completedOrgIds: new Set([9]),
    })
    expect(counts.failed).toBe(1)
    expect(counts.rehydrated).toBe(0)
  })

  it('stamps a draft in the same transaction that locks the plan, and does not project', async () => {
    const manager = em()
    const transaction = vi.fn(async (fn: (value: typeof manager) => Promise<void>) => fn(manager))
    const counts = await rehydratePlannerPlans(
      dataSource({ plans: [plan('draft')], transaction }) as never,
      { completedOrgIds: new Set([9]) },
    )
    expect(counts.rehydrated).toBe(1)
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(lockPlanRow).toHaveBeenCalledWith(manager, 1)
    expect(project).not.toHaveBeenCalled()
    expect(manager.planRow.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)
    expect(audit).toHaveBeenCalledTimes(1)
  })

  it('re-freezes an active plan inside that same transaction', async () => {
    const order: string[] = []
    lockPlanRow.mockImplementation(async () => {
      order.push('lock')
    })
    project.mockImplementation(async () => {
      order.push('project')
      return { units: [] }
    })
    refreezeKeepingPublishedAt.mockImplementation(async () => {
      order.push('freeze')
      return 4
    })
    const manager = em()
    const transaction = vi.fn(async (fn: (value: typeof manager) => Promise<void>) => fn(manager))
    const counts = await rehydratePlannerPlans(
      dataSource({ plans: [plan('active')], transaction }) as never,
      { completedOrgIds: new Set([9]) },
    )
    expect(counts).toMatchObject({ rehydrated: 1, failed: 0 })
    expect(transaction).toHaveBeenCalledTimes(1)
    expect(order).toEqual(['lock', 'project', 'freeze'])
    expect(project).toHaveBeenCalledWith(9, 'plan-a', undefined, { stitch: 'off', em: manager })
    expect(manager.planRow.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)
  })

  it('does not stamp or audit when the re-freeze projection throws', async () => {
    project.mockRejectedValue(new Error('project'))
    const manager = em()
    const transaction = vi.fn(async (fn: (value: typeof manager) => Promise<void>) => fn(manager))
    const counts = await rehydratePlannerPlans(
      dataSource({ plans: [plan('active')], transaction }) as never,
      { completedOrgIds: new Set([9]) },
    )
    expect(counts).toMatchObject({ rehydrated: 0, failed: 1 })
    expect(manager.planRow.hydrationVersion).toBe(0)
    expect(audit).not.toHaveBeenCalled()
  })

  it('classifies a location with no targetOrgId by the location practice', async () => {
    getDetail.mockResolvedValue({
      units: [
        {
          slug: 'loc',
          locationSlug: 'front',
          locationId: 4,
          operatingUnitId: null,
          targetOrgId: null,
          unattributed: false,
        },
      ],
    })
    const transaction = vi.fn()
    const counts = await rehydratePlannerPlans(
      dataSource({
        location: { orgId: 9, deactivatedAt: null },
        transaction,
      }) as never,
      { completedOrgIds: new Set([9]) },
    )
    expect(counts).toMatchObject({ rehydrated: 1, failed: 0 })
    expect(transaction).toHaveBeenCalled()
  })

  it('fails a plan when a pruned unit practice is outside the rollup', async () => {
    getDetail.mockResolvedValue({
      units: [
        {
          slug: 'loc',
          locationSlug: 'front',
          locationId: 4,
          operatingUnitId: null,
          targetOrgId: 99,
          unattributed: false,
        },
      ],
    })
    const transaction = vi.fn()
    const counts = await rehydratePlannerPlans(
      dataSource({
        location: { orgId: 99, deactivatedAt: null },
        transaction,
      }) as never,
      { completedOrgIds: new Set([9]) },
    )
    expect(counts).toMatchObject({ rehydrated: 0, failed: 1 })
    expect(transaction).not.toHaveBeenCalled()
    expect(audit).not.toHaveBeenCalled()
  })

  it('is a no-op on the second run, and runs again when the version becomes 2', async () => {
    const row = plan('draft')
    const source = versionedSource([row])
    const first = await rehydratePlannerPlans(source as never, { completedOrgIds: new Set([9]) })
    expect(first.rehydrated).toBe(1)
    expect(row.hydrationVersion).toBe(1)
    const second = await rehydratePlannerPlans(source as never, { completedOrgIds: new Set([9]) })
    expect(second).toMatchObject({ rehydrated: 0, failed: 0, skipped: 0 })
    expect(lockPlanRow).toHaveBeenCalledTimes(1)

    hydrationVersion.value = 2
    const third = await rehydratePlannerPlans(source as never, { completedOrgIds: new Set([9]) })
    expect(third.rehydrated).toBe(1)
    expect(row.hydrationVersion).toBe(2)
  })

  it('leaves publishedAt alone when it re-freezes an active plan', async () => {
    const publishedAt = new Date('2026-01-02T00:00:00.000Z')
    const row = plan('active')
    row.publishedAt = publishedAt
    await rehydratePlannerPlans(versionedSource([row]) as never, { completedOrgIds: new Set([9]) })
    expect(row.publishedAt).toEqual(publishedAt)
    expect(refreezeKeepingPublishedAt).toHaveBeenCalled()
  })

  it('counts an audit throw after the plan is stamped', async () => {
    audit.mockRejectedValueOnce(new Error('audit'))
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const row = plan('draft')
    const counts = await rehydratePlannerPlans(versionedSource([row]) as never, {
      completedOrgIds: new Set([9]),
    })
    expect(row.hydrationVersion).toBe(PLAN_HYDRATION_VERSION)
    expect(counts).toMatchObject({ rehydrated: 1, auditFailed: 1, failed: 0 })
    expect(log.mock.calls.some((call) => String(call[0]).includes('audit-failed'))).toBe(true)
    log.mockRestore()
  })

  it('fails a plan whose breakout throws and still stamps the next plan', async () => {
    getBreakout.mockImplementation(async (orgId?: number) => {
      if (orgId === 9) throw new Error('breakout')
      return { nodes: [] }
    })
    const broken = plan('draft')
    const other = plan('draft')
    other.id = 2
    other.slug = 'plan-b'
    other.orgId = 8
    const counts = await rehydratePlannerPlans(versionedSource([broken, other]) as never, {
      completedOrgIds: new Set([8, 9]),
    })
    expect(counts).toMatchObject({ rehydrated: 1, failed: 1 })
    expect(broken.hydrationVersion).toBe(0)
    expect(other.hydrationVersion).toBe(1)
  })

  it('fails an empty breakout when the only unit is outside the rollup', async () => {
    resolvePracticeOrgs.mockResolvedValue({ orgIds: [], orgSlugs: [] })
    getDetail.mockResolvedValue({
      units: [unit({ slug: 'front', locationSlug: 'front', targetOrgId: 9 })],
    })
    const row = plan('draft')
    const source = versionedSource([row])
    const counts = await rehydratePlannerPlans(source.ds as never, {
      completedOrgIds: new Set([9]),
    })
    expect(counts).toMatchObject({ rehydrated: 0, failed: 1 })
    expect(source.transaction).not.toHaveBeenCalled()
    expect(row.hydrationVersion).toBe(0)
    expect(audit).not.toHaveBeenCalled()
  })

  it('stamps a plan that skips unbound, deactivated, and no-actuals units', async () => {
    const base = { ...DEFAULT_INPUTS, atp: 5100 }
    getBreakout.mockResolvedValue({
      nodes: [{ id: 'loc:front', hydratedBase: base, pulledKeys: ['atp'] }],
    })
    getDetail.mockResolvedValue({
      units: [
        unit({ slug: 'loose' }),
        unit({
          slug: 'closed',
          locationSlug: 'closed',
          locationId: 4,
          targetOrgId: 9,
        }),
        unit({
          slug: 'quiet',
          locationSlug: 'quiet',
          locationId: 5,
          targetOrgId: 9,
        }),
        unit({ slug: 'front', locationSlug: 'front', locationId: 6, targetOrgId: 9 }),
      ],
    })
    const stored = {
      slug: 'front',
      model: {
        base: { ...DEFAULT_INPUTS },
        scenarios: [
          {
            id: 's',
            name: 'S',
            color: '#000',
            vals: {
              repurchaseRate: 9,
              declineRate: 1,
              declineIsAnnual: true,
              existingSeenRate: 2,
            },
          },
        ],
      },
    }
    const draft = {
      status: 'draft',
      workingSnapshot: { units: [{ slug: 'front', model: stored.model }] },
    }
    const row = plan('draft')
    const source = versionedSource([row], {
      locationFor(id: number) {
        return id === 4
          ? { orgId: 9, deactivatedAt: new Date('2026-01-01T00:00:00.000Z') }
          : { orgId: 9, deactivatedAt: null }
      },
      units: [stored],
      draft,
    })
    const counts = await rehydratePlannerPlans(source.ds as never, {
      completedOrgIds: new Set([9]),
    })
    expect(counts).toMatchObject({ rehydrated: 1, failed: 0 })
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorUserId: null,
        actorOrgId: 9,
        details: expect.objectContaining({
          unitsSkipped: { unbound: 1, targetDeactivated: 1, noActuals: 1 },
          unitsUpdated: 1,
          hydrationVersion: 1,
        }),
      }),
    )
    expect(stored.model.base).toEqual(base)
    expect(stored.model.scenarios?.[0]?.vals).not.toHaveProperty('repurchaseRate')
    expect(stored.model.scenarios?.[0]?.vals).not.toHaveProperty('declineRate')
    expect(stored.model.scenarios?.[0]?.vals).not.toHaveProperty('existingSeenRate')
    expect(draft.workingSnapshot.units[0]?.model.base).toEqual(base)
  })

  it('calls getBreakout once for two plans on the same org', async () => {
    const first = plan('draft')
    const second = plan('draft')
    second.id = 2
    second.slug = 'plan-b'
    await rehydratePlannerPlans(versionedSource([first, second]) as never, {
      completedOrgIds: new Set([9]),
    })
    expect(getBreakout).toHaveBeenCalledTimes(1)
    expect(getBreakout).toHaveBeenCalledWith(9, 'T12', null)
    expect(first.hydrationVersion).toBe(1)
    expect(second.hydrationVersion).toBe(1)
  })
})

type StoredPlan = ReturnType<typeof plan>

function unit(partial: {
  slug: string
  locationSlug?: string | null
  locationId?: number | null
  targetOrgId?: number | null
}) {
  return {
    slug: partial.slug,
    locationSlug: partial.locationSlug ?? null,
    locationId: partial.locationId ?? null,
    operatingUnitId: null,
    targetOrgId: partial.targetOrgId ?? null,
    unattributed: false,
  }
}

function versionedSource(
  rows: StoredPlan[],
  extras?: {
    locationFor?: (id: number) => { orgId: number; deactivatedAt: Date | null }
    units?: Array<{ slug: string; model: { base: unknown; scenarios?: Array<{ vals: object }> } }>
    draft?: { status: string; workingSnapshot: { units: Array<{ slug: string; model: unknown }> } }
  },
) {
  const transaction = vi.fn(async (fn: (manager: unknown) => Promise<void>) => {
    const manager = {
      getRepository: (entity: { name: string }) => ({
        find: async () => (entity.name === 'VcpPlanUnit' ? (extras?.units ?? []) : []),
        findOne: async (opts?: { where?: { id?: number } }) => {
          if (entity.name === 'VcpPlan') {
            return rows.find((row) => opts?.where?.id == null || row.id === opts.where.id) ?? null
          }
          if (entity.name === 'VcpPlanRevision') return extras?.draft ?? null
          return null
        },
      }),
      save: async (saved: unknown) => saved,
    }
    await fn(manager)
  })
  const ds = {
    getRepository: (entity: { name: string }) => {
      if (entity.name === 'VcpPlan') {
        return {
          find: async () => rows.filter((row) => row.hydrationVersion < hydrationVersion.value),
        }
      }
      return {
        find: async () => [],
        findOne: async (opts?: { where?: { id?: number } }) =>
          extras?.locationFor?.(opts?.where?.id ?? 0) ?? { orgId: 9, deactivatedAt: null },
      }
    },
    transaction,
  }
  return Object.assign(ds, { ds, transaction })
}
