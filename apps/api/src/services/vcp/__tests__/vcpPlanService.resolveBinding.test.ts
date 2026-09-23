import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { DEFAULT_INPUTS } from '../../archimedes/defaults'
import { Location } from '../../../entities/Location'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { Org } from '../../../entities/Org'
import { VcpPlan } from '../../../entities/VcpPlan'
import { VcpPlanGroup } from '../../../entities/VcpPlanGroup'
import { VcpPlanUnit } from '../../../entities/VcpPlanUnit'
import {
  createVcpPlanService,
  VcpPlanForbiddenError,
  VcpPlanValidationError,
} from '../vcpPlanService'
import { PLATFORM_ORG_TYPE_CODE, type ArchimedesInputs, type VcpPlanUnitModel } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'

vi.mock('../../operational/resolveOpsScope', () => ({
  resolveOpsScopeOrgIds: vi.fn(async (_ds: unknown, orgId: number) => [orgId]),
}))

function makeModel(atp: number): VcpPlanUnitModel {
  return { base: { ...DEFAULT_INPUTS, atp } satisfies ArchimedesInputs }
}

type Seed = {
  orgId: number
  locations: Array<{ id: number; orgId: number; deactivatedAt: Date | null }>
  operatingUnits: Array<{ id: number; orgId: number; deactivatedAt: Date | null }>
}

function makeBindingDataSource(seed: Seed) {
  let nextId = 1
  const plans: VcpPlan[] = []
  const units: VcpPlanUnit[] = []
  const orgs = [{ id: seed.orgId, deactivatedAt: null as Date | null }]
  const locations = [...seed.locations]
  const operatingUnits = [...seed.operatingUnits]

  function inValues(value: unknown): unknown[] | null {
    if (value == null || typeof value !== 'object') return null
    const op = value as { _type?: string; type?: string; _value?: unknown; value?: unknown }
    if ((op._type ?? op.type) !== 'in') return null
    const list = op._value ?? op.value
    return Array.isArray(list) ? list : [list]
  }

  const matchesDeactivated = (row: { deactivatedAt: Date | null }, where: unknown) => {
    if (where == null || typeof where !== 'object') return true
    // TypeORM IsNull() — treat any object operator as "must be null"
    if (
      'deactivatedAt' in (where as object) &&
      typeof (where as { deactivatedAt: unknown }).deactivatedAt === 'object' &&
      (where as { deactivatedAt: unknown }).deactivatedAt != null
    ) {
      return row.deactivatedAt == null
    }
    return true
  }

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
            async getMany() {
              return plans.filter((p) => p.deactivatedAt == null && p.orgId === seed.orgId)
            },
            orderBy() {
              return qb
            },
          }
          return qb
        },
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
          }
          return row
        },
        find: async (opts: { where: { planId: number } }) =>
          units.filter((u) => u.planId === opts.where.planId && u.deactivatedAt == null),
        findOne: async () => null,
        createQueryBuilder: () => {
          let planId: number | undefined
          let scopeKey: string | undefined
          let excludeUnitId: number | undefined
          const qb = {
            select() {
              return qb
            },
            addSelect() {
              return qb
            },
            where(_sql: string, params?: { planId?: number; scopeKey?: string }) {
              if (params?.planId != null) planId = params.planId
              if (params?.scopeKey != null) scopeKey = params.scopeKey
              return qb
            },
            andWhere(_sql: string, params?: { scopeKey?: string; excludeUnitId?: number }) {
              if (params?.scopeKey != null) scopeKey = params.scopeKey
              if (params?.excludeUnitId != null) excludeUnitId = params.excludeUnitId
              return qb
            },
            groupBy() {
              return qb
            },
            setLock() {
              return qb
            },
            async getRawMany() {
              return []
            },
            async getOne() {
              return (
                units.find(
                  (u) =>
                    u.deactivatedAt == null &&
                    u.planId === planId &&
                    u.scopeKey === scopeKey &&
                    (excludeUnitId == null || u.id !== excludeUnitId),
                ) ?? null
              )
            },
          }
          return qb
        },
      }
    }
    if (entity === VcpPlanGroup) {
      return {
        create: (data: Partial<VcpPlanGroup>) => Object.assign(new VcpPlanGroup(), data),
        save: async (row: VcpPlanGroup) => row,
        find: async () => [],
        findOne: async () => null,
        createQueryBuilder: () => {
          const qb = {
            select() {
              return qb
            },
            addSelect() {
              return qb
            },
            where() {
              return qb
            },
            andWhere() {
              return qb
            },
            groupBy() {
              return qb
            },
            async getRawMany() {
              return []
            },
          }
          return qb
        },
      }
    }
    if (entity === Org) {
      return {
        findOne: async (opts: { where: { id: number; deactivatedAt?: unknown } }) => {
          const row = orgs.find((o) => o.id === opts.where.id)
          if (row == null || !matchesDeactivated(row, opts.where)) return null
          return { id: row.id, slug: `org_${row.id}`, name: `Org ${row.id}` }
        },
        find: async (opts: { where: { id?: unknown }; select?: unknown }) => {
          const ids = inValues(opts.where.id) ?? []
          return orgs
            .filter((o) => ids.includes(o.id))
            .map((o) => ({ id: o.id, slug: `org_${o.id}`, name: `Org ${o.id}` }))
        },
      }
    }
    if (entity === Location) {
      return {
        findOne: async (opts: {
          where: { id: number; orgId: number; deactivatedAt?: unknown }
          select?: unknown
        }) => {
          const row = locations.find((l) => l.id === opts.where.id && l.orgId === opts.where.orgId)
          if (row == null || !matchesDeactivated(row, opts.where)) return null
          return { id: row.id }
        },
        find: async (opts: { where: { id?: unknown }; select?: unknown }) => {
          const ids = inValues(opts.where.id) ?? []
          return locations
            .filter((l) => ids.includes(l.id))
            .map((l) => ({ id: l.id, slug: `loc_${l.id}`, name: `Loc ${l.id}` }))
        },
      }
    }
    if (entity === OperatingUnit) {
      return {
        findOne: async (opts: {
          where: { id: number; orgId: number; deactivatedAt?: unknown }
          select?: unknown
        }) => {
          const row = operatingUnits.find(
            (ou) => ou.id === opts.where.id && ou.orgId === opts.where.orgId,
          )
          if (row == null || !matchesDeactivated(row, opts.where)) return null
          return { id: row.id }
        },
        find: async (opts: { where: { id?: unknown }; select?: unknown }) => {
          const ids = inValues(opts.where.id) ?? []
          return operatingUnits
            .filter((ou) => ids.includes(ou.id))
            .map((ou) => ({ id: ou.id, slug: `ou_${ou.id}`, name: `OU ${ou.id}` }))
        },
      }
    }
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
        return (repoFor(VcpPlan) as { save: (r: VcpPlan) => Promise<VcpPlan> }).save(row)
      }
      if (row instanceof VcpPlanUnit) {
        return (repoFor(VcpPlanUnit) as { save: (r: VcpPlanUnit) => Promise<VcpPlanUnit> }).save(
          row,
        )
      }
      throw new Error('unexpected entity in save')
    },
  }

  return {
    ds: {
      getRepository: (entity: EntityTarget<unknown>) => repoFor(entity),
      transaction: async <T>(fn: (manager: typeof em) => Promise<T>) => fn(em),
    } as unknown as DataSource,
  }
}

describe('VcpPlanService resolveBinding (via createUnit)', () => {
  const ORG_ID = 42
  let service: ReturnType<typeof createVcpPlanService>
  let planSlug: string
  const principal = testPrincipal({
    userId: 1,
    orgId: ORG_ID,
    effectiveOrgId: ORG_ID,
  })

  beforeEach(async () => {
    const { ds } = makeBindingDataSource({
      orgId: ORG_ID,
      locations: [{ id: 9, orgId: ORG_ID, deactivatedAt: null }],
      operatingUnits: [
        { id: 7, orgId: ORG_ID, deactivatedAt: null },
        { id: 8, orgId: 999, deactivatedAt: null },
        { id: 11, orgId: ORG_ID, deactivatedAt: new Date('2026-01-01T00:00:00.000Z') },
      ],
    })
    service = createVcpPlanService(ds)
    const detail = await service.create(ORG_ID, {
      name: 'Binding plan',
      kind: 'calculator',
      startDate: '2027-03-01',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    planSlug = detail.slug
  })

  it('rejects locationId and operatingUnitId together', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Both',
        targetOrgId: ORG_ID,
        locationId: 9,
        operatingUnitId: 7,
      }),
    ).rejects.toBeInstanceOf(VcpPlanValidationError)
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Both',
        targetOrgId: ORG_ID,
        locationId: 9,
        operatingUnitId: 7,
      }),
    ).rejects.toThrow(/mutually exclusive/)
  })

  it('rejects an operating unit on the wrong organization', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Wrong org OU',
        targetOrgId: ORG_ID,
        operatingUnitId: 8,
      }),
    ).rejects.toThrow(/operatingUnitId not found on target organization/)
  })

  it('rejects a deactivated operating unit', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Dead OU',
        targetOrgId: ORG_ID,
        operatingUnitId: 11,
      }),
    ).rejects.toThrow(/operatingUnitId not found on target organization/)
  })

  it('rejects locationId 0 as not a location row', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Sentinel',
        targetOrgId: ORG_ID,
        locationId: 0,
      }),
    ).rejects.toThrow(/locationId not found/)
  })

  it('rejects unattributed together with locationId', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Both',
        targetOrgId: ORG_ID,
        locationId: 9,
        unattributed: true,
      }),
    ).rejects.toThrow(/mutually exclusive/)
  })

  it('creates an unattributed unit with org scope key', async () => {
    const after = await service.createUnit(principal, planSlug, {
      label: 'Unattributed bucket',
      targetOrgId: ORG_ID,
      unattributed: true,
    })
    const unit = after.units.find((u) => u.label === 'Unattributed bucket')
    expect(unit).toBeDefined()
    expect(unit!.unattributed).toBe(true)
    expect(unit!.scopeKey).toBe(`org:${ORG_ID}:unattributed`)
    expect(unit!.locationId).toBeNull()
  })

  it('rejects a second unattributed unit on the same practice', async () => {
    await service.createUnit(principal, planSlug, {
      label: 'First unattributed',
      targetOrgId: ORG_ID,
      unattributed: true,
    })
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Second unattributed',
        targetOrgId: ORG_ID,
        unattributed: true,
      }),
    ).rejects.toThrow(/already exists/)
  })

  it('rejects a target org outside operational scope', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Other practice',
        targetOrgId: 999,
      }),
    ).rejects.toBeInstanceOf(VcpPlanForbiddenError)
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Other practice',
        targetOrgId: 999,
      }),
    ).rejects.toThrow(/outside operational scope/)
  })

  it('rejects an out-of-scope target for an operator switched into the customer hat', async () => {
    const operatorOnCustomer = testPrincipal({
      userId: 99,
      orgId: ORG_ID,
      effectiveOrgId: ORG_ID,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      actingAsUserId: null,
    })
    await expect(
      service.createUnit(operatorOnCustomer, planSlug, {
        label: 'Other practice',
        targetOrgId: 999,
      }),
    ).rejects.toBeInstanceOf(VcpPlanForbiddenError)
  })

  it('accepts a same-org operating unit binding', async () => {
    const after = await service.createUnit(principal, planSlug, {
      label: 'Midwest',
      targetOrgId: ORG_ID,
      operatingUnitId: 7,
    })
    const unit = after.units.find((u) => u.label === 'Midwest')
    expect(unit).toBeDefined()
    expect(unit!.operatingUnitId).toBe(7)
    expect(unit!.locationId).toBeNull()
    expect(unit!.scopeKey).toBe(`org:${ORG_ID}:ou:7`)
  })
})

describe('VcpPlanService resolveBinding group units', () => {
  const NETWORK_ID = 50
  const PRACTICE_ID = 42
  let service: ReturnType<typeof createVcpPlanService>
  let planSlug: string
  const principal = testPrincipal({
    userId: 1,
    orgId: NETWORK_ID,
    effectiveOrgId: NETWORK_ID,
  })

  beforeEach(async () => {
    const { ds } = makeBindingDataSource({
      orgId: NETWORK_ID,
      locations: [],
      operatingUnits: [
        { id: 9, orgId: NETWORK_ID, deactivatedAt: null },
        { id: 7, orgId: PRACTICE_ID, deactivatedAt: null },
      ],
    })
    service = createVcpPlanService(ds)
    const detail = await service.create(NETWORK_ID, {
      name: 'Group bind plan',
      kind: 'calculator',
      startDate: '2027-03-01',
      projectionMonths: 36,
      initialUnit: { label: 'Primary', model: makeModel(3000) },
    })
    planSlug = detail.slug
  })

  it('binds a group unit to the practice-group Network', async () => {
    const after = await service.createUnit(principal, planSlug, {
      label: 'Waterloo',
      targetOrgId: NETWORK_ID,
      operatingUnitId: 9,
    })
    const unit = after.units.find((u) => u.label === 'Waterloo')
    expect(unit).toBeDefined()
    expect(unit!.operatingUnitId).toBe(9)
    expect(unit!.scopeKey).toBe(`org:${NETWORK_ID}:ou:9`)
  })

  it('rejects binding a leaf unit to the Network org id', async () => {
    await expect(
      service.createUnit(principal, planSlug, {
        label: 'Leaf on network',
        targetOrgId: NETWORK_ID,
        operatingUnitId: 7,
      }),
    ).rejects.toThrow(/operatingUnitId not found on target organization/)
  })
})
