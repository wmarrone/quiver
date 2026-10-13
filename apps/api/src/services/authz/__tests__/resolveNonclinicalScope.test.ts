import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { Location } from '../../../entities/Location'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { OperatingUnitMemberUnit } from '../../../entities/OperatingUnitMemberUnit'
import { Org } from '../../../entities/Org'
import { UserOperatingUnitGrant } from '../../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../entities/UserOrgMembership'
import {
  inScopeLocationIds,
  intersectNonclinicalScopeWithOrg,
  resolveNonclinicalScopeForIdentity,
} from '../resolveNonclinicalScope'

const AUD = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code

type MemRow = {
  userId: number
  orgId: number
  nonclinicalScope: number
  deactivatedAt: Date | null
  isAdmin?: boolean
}
type GrantRow = { userId: number; orgId: number; operatingUnitId: number }
type UnitRow = {
  id: number
  orgId: number
  slug: string
  deactivatedAt: Date | null
}
type LocRow = {
  id: number
  orgId: number
  operatingUnitId: number | null
  deactivatedAt: Date | null
}
type OrgRow = { id: number; type: number; isPracticeGroup: boolean; deactivatedAt: Date | null }
type LeafLink = { groupUnitId: number; leafUnitId: number }

function ds(opts: {
  membership?: MemRow | null
  grants?: GrantRow[]
  units?: UnitRow[]
  locations?: LocRow[]
  orgs?: OrgRow[]
  leafLinks?: LeafLink[]
}): DataSource {
  const membership = opts.membership ?? null
  const grants = opts.grants ?? []
  const units = opts.units ?? []
  const locations = opts.locations ?? []
  const orgs = opts.orgs ?? []
  const leafLinks = opts.leafLinks ?? []
  return {
    getRepository: (e: object) => {
      if (e === Org) {
        return {
          findOne: async ({ where }: { where: { id: number } }) =>
            orgs.find((o) => o.id === where.id && o.deactivatedAt == null) ?? null,
          find: async ({ where }: { where: { id?: unknown } }) => {
            const ids =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : typeof where.id === 'number'
                  ? [where.id]
                  : null
            return orgs.filter(
              (o) => o.deactivatedAt == null && (ids == null || ids.includes(o.id)),
            )
          },
        }
      }
      if (e === OperatingUnitMemberUnit) {
        return {
          find: async ({ where }: { where: { groupUnitId?: unknown } }) => {
            const ids =
              where.groupUnitId != null &&
              typeof where.groupUnitId === 'object' &&
              'value' in where.groupUnitId &&
              Array.isArray((where.groupUnitId as { value: unknown }).value)
                ? (where.groupUnitId as { value: number[] }).value
                : typeof where.groupUnitId === 'number'
                  ? [where.groupUnitId]
                  : null
            return leafLinks.filter((r) => (ids == null ? true : ids.includes(r.groupUnitId)))
          },
        }
      }
      if (e === UserOrgMembership) {
        return {
          findOne: async ({ where }: { where: { userId: number; orgId: number } }) => {
            if (
              membership != null &&
              membership.userId === where.userId &&
              membership.orgId === where.orgId &&
              membership.deactivatedAt == null
            ) {
              return membership
            }
            return null
          },
        }
      }
      if (e === UserOperatingUnitGrant) {
        return {
          find: async ({ where }: { where: { userId: number; orgId: number } }) =>
            grants.filter((g) => g.userId === where.userId && g.orgId === where.orgId),
        }
      }
      if (e === OperatingUnit) {
        return {
          count: async ({ where }: { where: { orgId?: number } }) =>
            units.filter(
              (u) => (where.orgId == null || u.orgId === where.orgId) && u.deactivatedAt == null,
            ).length,
          findOne: async ({ where }: { where: { id: number } }) =>
            units.find((u) => u.id === where.id && u.deactivatedAt == null) ?? null,
          find: async ({ where }: { where: { id: unknown; orgId?: number } }) => {
            const ids =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : []
            return units.filter(
              (u) =>
                ids.includes(u.id) &&
                (where.orgId == null || u.orgId === where.orgId) &&
                u.deactivatedAt == null,
            )
          },
        }
      }
      if (e === Location) {
        return {
          find: async ({
            where,
          }: {
            where: { orgId?: number; id?: unknown; operatingUnitId?: unknown }
          }) => {
            const ouIds =
              where.operatingUnitId != null &&
              typeof where.operatingUnitId === 'object' &&
              'value' in where.operatingUnitId &&
              Array.isArray((where.operatingUnitId as { value: unknown }).value)
                ? (where.operatingUnitId as { value: number[] }).value
                : typeof where.operatingUnitId === 'number'
                  ? [where.operatingUnitId]
                  : []
            const locIds =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? (where.id as { value: number[] }).value
                : []
            return locations.filter((l) => {
              if (l.deactivatedAt != null) return false
              if (where.orgId != null && l.orgId !== where.orgId) return false
              if (locIds.length > 0 && !locIds.includes(l.id)) return false
              if (
                ouIds.length > 0 &&
                (l.operatingUnitId == null || !ouIds.includes(l.operatingUnitId))
              ) {
                return false
              }
              return locIds.length > 0 || ouIds.length > 0 || where.orgId != null
            })
          },
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

describe('resolveNonclinicalScopeForIdentity', () => {
  it('operators not impersonating are unrestricted', async () => {
    const a = await resolveNonclinicalScopeForIdentity(ds({}), {
      userId: 1,
      orgId: 10,
      orgType: AUD,
      isCrossOrg: false,
      operatorNotImpersonating: true,
    })
    expect(a).toEqual({ kind: 'unrestricted' })
  })

  it('cross-org does not by itself become unrestricted', async () => {
    const b = await resolveNonclinicalScopeForIdentity(ds({}), {
      userId: 1,
      orgId: 10,
      orgType: AUD,
      isCrossOrg: true,
      operatorNotImpersonating: false,
    })
    expect(b).toEqual({ kind: 'none' })
  })

  it('non-practice home is unrestricted', async () => {
    const s = await resolveNonclinicalScopeForIdentity(ds({}), {
      userId: 1,
      orgId: 10,
      orgType: NETWORK,
      isCrossOrg: false,
      operatorNotImpersonating: false,
    })
    expect(s).toEqual({ kind: 'unrestricted' })
  })

  it('practice none (or missing membership) is none', async () => {
    const missing = await resolveNonclinicalScopeForIdentity(ds({}), {
      userId: 1,
      orgId: 10,
      orgType: AUD,
      isCrossOrg: false,
      operatorNotImpersonating: false,
    })
    expect(missing).toEqual({ kind: 'none' })
    const none = await resolveNonclinicalScopeForIdentity(
      ds({ membership: { userId: 1, orgId: 10, nonclinicalScope: 0, deactivatedAt: null } }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(none).toEqual({ kind: 'none' })
  })

  it('practice admin with no operating units is unrestricted even when the grant is none', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        membership: {
          userId: 1,
          orgId: 10,
          nonclinicalScope: 0,
          isAdmin: true,
          deactivatedAt: null,
        },
      }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s).toEqual({ kind: 'unrestricted' })
  })

  it('practice admin stays none once the practice has an operating unit', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        membership: {
          userId: 1,
          orgId: 10,
          nonclinicalScope: 0,
          isAdmin: true,
          deactivatedAt: null,
        },
        units: [{ id: 1, orgId: 10, slug: 'main', deactivatedAt: null }],
      }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s).toEqual({ kind: 'none' })
  })

  it('non-admin stays none when the practice has no operating units', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        membership: {
          userId: 1,
          orgId: 10,
          nonclinicalScope: 0,
          isAdmin: false,
          deactivatedAt: null,
        },
      }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s).toEqual({ kind: 'none' })
  })

  it('practice grant is unrestricted', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({ membership: { userId: 1, orgId: 10, nonclinicalScope: 1, deactivatedAt: null } }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s).toEqual({ kind: 'unrestricted' })
  })

  it('units grant loads live units and member locations; excludes unassigned and deactivated', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        membership: { userId: 1, orgId: 10, nonclinicalScope: 2, deactivatedAt: null },
        grants: [
          { userId: 1, orgId: 10, operatingUnitId: 1 },
          { userId: 1, orgId: 10, operatingUnitId: 2 },
        ],
        units: [
          { id: 1, orgId: 10, slug: 'audhq', deactivatedAt: null },
          { id: 2, orgId: 10, slug: 'dead', deactivatedAt: new Date() },
        ],
        locations: [
          { id: 100, orgId: 10, operatingUnitId: 1, deactivatedAt: null },
          { id: 101, orgId: 10, operatingUnitId: 1, deactivatedAt: new Date() },
          { id: 102, orgId: 10, operatingUnitId: null, deactivatedAt: null },
          { id: 103, orgId: 10, operatingUnitId: 2, deactivatedAt: null },
        ],
      }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s.kind).toBe('units')
    if (s.kind === 'units') {
      expect(s.operatingUnitIds).toEqual([1])
      expect(s.operatingUnitSlugs).toEqual(['audhq'])
      expect(s.locationIds).toEqual([100])
    }
    expect(inScopeLocationIds(s)).toEqual([100])
  })

  it('units with zero live grants is none', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        membership: { userId: 1, orgId: 10, nonclinicalScope: 2, deactivatedAt: null },
        grants: [{ userId: 1, orgId: 10, operatingUnitId: 2 }],
        units: [{ id: 2, orgId: 10, slug: 'dead', deactivatedAt: new Date() }],
      }),
      {
        userId: 1,
        orgId: 10,
        orgType: AUD,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s).toEqual({ kind: 'none' })
    expect(inScopeLocationIds(s)).toEqual([])
    expect(inScopeLocationIds({ kind: 'unrestricted' })).toBeNull()
  })

  it('practice-group units grant expands to member locations and includes leaf ids', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        orgs: [{ id: 50, type: NETWORK, isPracticeGroup: true, deactivatedAt: null }],
        membership: { userId: 1, orgId: 50, nonclinicalScope: 2, deactivatedAt: null },
        grants: [{ userId: 1, orgId: 50, operatingUnitId: 9 }],
        units: [
          { id: 9, orgId: 50, slug: 'waterloo', deactivatedAt: null },
          { id: 21, orgId: 10, slug: 'waterloo-a', deactivatedAt: null },
          { id: 22, orgId: 11, slug: 'waterloo-b', deactivatedAt: null },
        ],
        leafLinks: [
          { groupUnitId: 9, leafUnitId: 21 },
          { groupUnitId: 9, leafUnitId: 22 },
        ],
        locations: [
          { id: 301, orgId: 10, operatingUnitId: 21, deactivatedAt: null },
          { id: 401, orgId: 11, operatingUnitId: 22, deactivatedAt: null },
          { id: 302, orgId: 10, operatingUnitId: null, deactivatedAt: null },
        ],
      }),
      {
        userId: 1,
        orgId: 50,
        orgType: NETWORK,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s.kind).toBe('units')
    if (s.kind === 'units') {
      expect(s.operatingUnitSlugs).toEqual(['waterloo'])
      expect(s.operatingUnitIds.sort((a, b) => a - b)).toEqual([9, 21, 22])
      expect(s.locationIds.sort((a, b) => a - b)).toEqual([301, 401])
    }
  })

  it('practice-group none is none', async () => {
    const s = await resolveNonclinicalScopeForIdentity(
      ds({
        orgs: [{ id: 50, type: NETWORK, isPracticeGroup: true, deactivatedAt: null }],
        membership: { userId: 1, orgId: 50, nonclinicalScope: 0, deactivatedAt: null },
      }),
      {
        userId: 1,
        orgId: 50,
        orgType: NETWORK,
        isCrossOrg: false,
        operatorNotImpersonating: false,
      },
    )
    expect(s).toEqual({ kind: 'none' })
  })

  it('intersectNonclinicalScopeWithOrg keeps only the target practice locations and units', async () => {
    const narrowed = await intersectNonclinicalScopeWithOrg(
      ds({
        units: [
          { id: 9, orgId: 50, slug: 'waterloo', deactivatedAt: null },
          { id: 21, orgId: 10, slug: 'waterloo-a', deactivatedAt: null },
          { id: 22, orgId: 11, slug: 'waterloo-b', deactivatedAt: null },
        ],
        locations: [
          { id: 301, orgId: 10, operatingUnitId: 21, deactivatedAt: null },
          { id: 401, orgId: 11, operatingUnitId: 22, deactivatedAt: null },
        ],
      }),
      {
        kind: 'units',
        operatingUnitIds: [9, 21, 22],
        operatingUnitSlugs: ['waterloo'],
        locationIds: [301, 401],
      },
      10,
    )
    expect(narrowed.kind).toBe('units')
    if (narrowed.kind === 'units') {
      expect(narrowed.locationIds).toEqual([301])
      expect(narrowed.operatingUnitIds).toEqual([21])
      expect(narrowed.operatingUnitSlugs).toEqual(['waterloo-a'])
    }
  })

  it('intersectNonclinicalScopeWithOrg still narrows units when locationIds is empty', async () => {
    const narrowed = await intersectNonclinicalScopeWithOrg(
      ds({
        units: [{ id: 21, orgId: 10, slug: 'waterloo-a', deactivatedAt: null }],
      }),
      {
        kind: 'units',
        operatingUnitIds: [9, 21],
        operatingUnitSlugs: ['waterloo', 'waterloo-a'],
        locationIds: [],
      },
      10,
    )
    expect(narrowed.kind).toBe('units')
    if (narrowed.kind === 'units') {
      expect(narrowed.locationIds).toEqual([])
      expect(narrowed.operatingUnitIds).toEqual([21])
      expect(narrowed.operatingUnitSlugs).toEqual(['waterloo-a'])
    }
  })
})
