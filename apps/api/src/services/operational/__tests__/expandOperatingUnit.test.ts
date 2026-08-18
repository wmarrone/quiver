import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import { Location } from '../../../entities/Location'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { OperatingUnitMemberLocation } from '../../../entities/OperatingUnitMemberLocation'
import { OperatingUnitMemberUnit } from '../../../entities/OperatingUnitMemberUnit'
import { Org } from '../../../entities/Org'
import {
  assertExclusiveGroupMembership,
  deleteDirectGroupMembershipsForLocations,
  expandOperatingUnitToLocationIds,
  ownerCanHaveOperatingUnit,
} from '../expandOperatingUnit'

const { resolveOpsScopeOrgIds } = vi.hoisted(() => ({
  resolveOpsScopeOrgIds: vi.fn(),
}))

vi.mock('../resolveOpsScope', () => ({
  resolveOpsScopeOrgIds,
}))

type OrgRow = { id: number; isPracticeGroup: boolean; deactivatedAt: Date | null }
type UnitRow = { id: number; orgId: number; deactivatedAt: Date | null }
type LocRow = {
  id: number
  orgId: number
  operatingUnitId: number | null
  deactivatedAt: Date | null
}
type LeafLink = { groupUnitId: number; leafUnitId: number }
type LocLink = { groupUnitId: number; locationId: number }

function inValues(value: unknown): number[] | null {
  if (value == null || typeof value !== 'object') return null
  const op = value as { _type?: string; type?: string; _value?: unknown; value?: unknown }
  if ((op._type ?? op.type) !== 'in') return null
  const list = op._value ?? op.value
  return Array.isArray(list) ? (list as number[]) : [list as number]
}

function isNullOp(value: unknown): boolean {
  return value != null && typeof value === 'object'
}

function makeDs(seed: {
  orgs: OrgRow[]
  units: UnitRow[]
  locations: LocRow[]
  leafLinks?: LeafLink[]
  locLinks?: LocLink[]
}): DataSource {
  const leafLinks = seed.leafLinks ?? []
  const locLinks = seed.locLinks ?? []
  return {
    getRepository: (e: object) => {
      if (e === Org) {
        return {
          findOne: async ({ where }: { where: { id: number } }) =>
            seed.orgs.find((o) => o.id === where.id && o.deactivatedAt == null) ?? null,
          find: async ({ where }: { where: { id?: unknown; deactivatedAt?: unknown } }) => {
            const ids = inValues(where.id)
            return seed.orgs.filter((o) => {
              if (ids != null && !ids.includes(o.id)) return false
              if (isNullOp(where.deactivatedAt) && o.deactivatedAt != null) return false
              return true
            })
          },
        }
      }
      if (e === OperatingUnit) {
        return {
          findOne: async ({ where }: { where: { id: number } }) =>
            seed.units.find((u) => u.id === where.id && u.deactivatedAt == null) ?? null,
          find: async ({ where }: { where: { id?: unknown; deactivatedAt?: unknown } }) => {
            const ids = inValues(where.id)
            return seed.units.filter((u) => {
              if (ids != null && !ids.includes(u.id)) return false
              if (isNullOp(where.deactivatedAt) && u.deactivatedAt != null) return false
              return true
            })
          },
        }
      }
      if (e === Location) {
        return {
          find: async ({
            where,
          }: {
            where: { id?: unknown; operatingUnitId?: unknown; deactivatedAt?: unknown }
          }) => {
            const ids = inValues(where.id)
            const ouIds = inValues(where.operatingUnitId)
            const ouExact =
              typeof where.operatingUnitId === 'number' ? where.operatingUnitId : null
            return seed.locations.filter((l) => {
              if (isNullOp(where.deactivatedAt) && l.deactivatedAt != null) return false
              if (ids != null && !ids.includes(l.id)) return false
              if (ouIds != null && (l.operatingUnitId == null || !ouIds.includes(l.operatingUnitId))) {
                return false
              }
              if (ouExact != null && l.operatingUnitId !== ouExact) return false
              return true
            })
          },
        }
      }
      if (e === OperatingUnitMemberUnit) {
        return {
          find: async ({ where }: { where: { groupUnitId?: unknown; leafUnitId?: unknown } }) => {
            const groupIds = inValues(where.groupUnitId)
            const leafIds = inValues(where.leafUnitId)
            return leafLinks.filter((r) => {
              if (typeof where.groupUnitId === 'number' && r.groupUnitId !== where.groupUnitId) {
                return false
              }
              if (groupIds != null && !groupIds.includes(r.groupUnitId)) return false
              if (leafIds != null && !leafIds.includes(r.leafUnitId)) return false
              return true
            })
          },
        }
      }
      if (e === OperatingUnitMemberLocation) {
        return {
          find: async ({ where }: { where: { groupUnitId?: unknown; locationId?: unknown } }) => {
            const groupIds = inValues(where.groupUnitId)
            const locIds = inValues(where.locationId)
            return locLinks.filter((r) => {
              if (typeof where.groupUnitId === 'number' && r.groupUnitId !== where.groupUnitId) {
                return false
              }
              if (groupIds != null && !groupIds.includes(r.groupUnitId)) return false
              if (locIds != null && !locIds.includes(r.locationId)) return false
              return true
            })
          },
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

const GROUP_ORG = 1
const PRAC_A = 10
const PRAC_B = 20
const GROUP_UNIT = 100
const LEAF_A = 201
const LEAF_B = 202
const LOC_A = 1001
const LOC_B = 2001
const LOC_UNASSIGNED = 1003
const LOC_DEAD = 1004

function groupSeed(over?: Partial<Parameters<typeof makeDs>[0]>) {
  return makeDs({
    orgs: [
      { id: GROUP_ORG, isPracticeGroup: true, deactivatedAt: null },
      { id: PRAC_A, isPracticeGroup: false, deactivatedAt: null },
      { id: PRAC_B, isPracticeGroup: false, deactivatedAt: null },
    ],
    units: [
      { id: GROUP_UNIT, orgId: GROUP_ORG, deactivatedAt: null },
      { id: LEAF_A, orgId: PRAC_A, deactivatedAt: null },
      { id: LEAF_B, orgId: PRAC_B, deactivatedAt: null },
    ],
    locations: [
      { id: LOC_A, orgId: PRAC_A, operatingUnitId: LEAF_A, deactivatedAt: null },
      { id: LOC_B, orgId: PRAC_B, operatingUnitId: LEAF_B, deactivatedAt: null },
      { id: LOC_UNASSIGNED, orgId: PRAC_A, operatingUnitId: null, deactivatedAt: null },
      { id: LOC_DEAD, orgId: PRAC_A, operatingUnitId: LEAF_A, deactivatedAt: new Date() },
    ],
    leafLinks: [
      { groupUnitId: GROUP_UNIT, leafUnitId: LEAF_A },
      { groupUnitId: GROUP_UNIT, leafUnitId: LEAF_B },
    ],
    locLinks: [],
    ...over,
  })
}

describe('expandOperatingUnitToLocationIds', () => {
  it('leaf unit returns active locations with that operating_unit_id', async () => {
    const ids = await expandOperatingUnitToLocationIds(groupSeed(), LEAF_A)
    expect(ids.sort((a, b) => a - b)).toEqual([LOC_A])
  })

  it('group of leaves unions member locations and excludes deactivated', async () => {
    const ids = await expandOperatingUnitToLocationIds(groupSeed(), GROUP_UNIT)
    expect(ids.sort((a, b) => a - b)).toEqual([LOC_A, LOC_B])
  })

  it('group unit includes live direct member locations', async () => {
    const ds = groupSeed({
      leafLinks: [{ groupUnitId: GROUP_UNIT, leafUnitId: LEAF_A }],
      locLinks: [{ groupUnitId: GROUP_UNIT, locationId: LOC_UNASSIGNED }],
    })
    const ids = await expandOperatingUnitToLocationIds(ds, GROUP_UNIT)
    expect(ids.sort((a, b) => a - b)).toEqual([LOC_A, LOC_UNASSIGNED])
  })

  it('deactivated member leaves are excluded from the location union', async () => {
    const ds = groupSeed({
      units: [
        { id: GROUP_UNIT, orgId: GROUP_ORG, deactivatedAt: null },
        { id: LEAF_A, orgId: PRAC_A, deactivatedAt: new Date() },
        { id: LEAF_B, orgId: PRAC_B, deactivatedAt: null },
      ],
      leafLinks: [
        { groupUnitId: GROUP_UNIT, leafUnitId: LEAF_A },
        { groupUnitId: GROUP_UNIT, leafUnitId: LEAF_B },
      ],
    })
    const ids = await expandOperatingUnitToLocationIds(ds, GROUP_UNIT)
    expect(ids).toEqual([LOC_B])
  })

  it('deactivated direct members are excluded', async () => {
    const ds = groupSeed({
      leafLinks: [],
      locLinks: [
        { groupUnitId: GROUP_UNIT, locationId: LOC_UNASSIGNED },
        { groupUnitId: GROUP_UNIT, locationId: LOC_DEAD },
      ],
    })
    const ids = await expandOperatingUnitToLocationIds(ds, GROUP_UNIT)
    expect(ids).toEqual([LOC_UNASSIGNED])
  })
})

describe('assertExclusiveGroupMembership', () => {
  beforeEach(() => {
    resolveOpsScopeOrgIds.mockResolvedValue([GROUP_ORG, PRAC_A, PRAC_B])
  })

  it('rejects a location that would join both via its leaf and as a direct member', async () => {
    const result = await assertExclusiveGroupMembership(groupSeed(), {
      id: GROUP_UNIT,
      orgId: GROUP_ORG,
    } as OperatingUnit, {
      leafUnitIds: [LEAF_A],
      locationIds: [LOC_A],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toMatch(/unassigned|both via its leaf unit/)
    }
  })

  it('rejects a direct location that already has a leaf unit', async () => {
    const result = await assertExclusiveGroupMembership(groupSeed(), {
      id: GROUP_UNIT,
      orgId: GROUP_ORG,
    } as OperatingUnit, {
      leafUnitIds: [],
      locationIds: [LOC_A],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toMatch(/unassigned/)
    }
  })

  it('rejects a leaf already in another group unit', async () => {
    const ds = groupSeed({
      leafLinks: [{ groupUnitId: 999, leafUnitId: LEAF_A }],
    })
    const result = await assertExclusiveGroupMembership(ds, {
      id: GROUP_UNIT,
      orgId: GROUP_ORG,
    } as OperatingUnit, {
      leafUnitIds: [LEAF_A],
      locationIds: [],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toMatch(/at most one group unit/)
    }
  })

  it('accepts leaf units from portfolio practices', async () => {
    const result = await assertExclusiveGroupMembership(groupSeed(), {
      id: GROUP_UNIT,
      orgId: GROUP_ORG,
    } as OperatingUnit, {
      leafUnitIds: [LEAF_A, LEAF_B],
      locationIds: [],
    })
    expect(result).toEqual({ ok: true, locationIds: [LOC_A, LOC_B] })
  })
})

describe('deleteDirectGroupMembershipsForLocations', () => {
  it('deletes direct membership rows for the given locations', async () => {
    const deleted: Array<{ locationId: object }> = []
    const db = {
      getRepository: (e: object) => {
        if (e === OperatingUnitMemberLocation) {
          return {
            delete: async (where: { locationId: object }) => {
              deleted.push(where)
            },
          }
        }
        return {}
      },
    } as unknown as EntityManager
    await deleteDirectGroupMembershipsForLocations(db, [LOC_UNASSIGNED, LOC_UNASSIGNED])
    expect(deleted).toHaveLength(1)
  })
})

describe('ownerCanHaveOperatingUnit', () => {
  it('allows practices and practice-group Networks only', () => {
    expect(ownerCanHaveOperatingUnit({ type: 2, isPracticeGroup: false })).toBe(true)
    expect(ownerCanHaveOperatingUnit({ type: 1, isPracticeGroup: true })).toBe(true)
    expect(ownerCanHaveOperatingUnit({ type: 1, isPracticeGroup: false })).toBe(false)
  })
})
