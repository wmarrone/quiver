import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { Location } from '../../../entities/Location'
import { OperatingUnit } from '../../../entities/OperatingUnit'
import { UserOperatingUnitGrant } from '../../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../../entities/UserOrgMembership'
import {
  inScopeLocationIds,
  resolveNonclinicalScopeForIdentity,
} from '../resolveNonclinicalScope'

const AUD = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code

type MemRow = { userId: number; orgId: number; nonclinicalScope: number; deactivatedAt: Date | null }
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

function ds(opts: {
  membership?: MemRow | null
  grants?: GrantRow[]
  units?: UnitRow[]
  locations?: LocRow[]
}): DataSource {
  const membership = opts.membership ?? null
  const grants = opts.grants ?? []
  const units = opts.units ?? []
  const locations = opts.locations ?? []
  return {
    getRepository: (e: object) => {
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
          find: async ({ where }: { where: { id: unknown; orgId: number } }) => {
            const ids =
              where.id != null &&
              typeof where.id === 'object' &&
              'value' in where.id &&
              Array.isArray((where.id as { value: unknown }).value)
                ? ((where.id as { value: number[] }).value)
                : []
            return units.filter(
              (u) => ids.includes(u.id) && u.orgId === where.orgId && u.deactivatedAt == null,
            )
          },
        }
      }
      if (e === Location) {
        return {
          find: async ({ where }: { where: { orgId: number; operatingUnitId: unknown } }) => {
            const ids =
              where.operatingUnitId != null &&
              typeof where.operatingUnitId === 'object' &&
              'value' in where.operatingUnitId &&
              Array.isArray((where.operatingUnitId as { value: unknown }).value)
                ? ((where.operatingUnitId as { value: number[] }).value)
                : []
            return locations.filter(
              (l) =>
                l.orgId === where.orgId &&
                l.operatingUnitId != null &&
                ids.includes(l.operatingUnitId) &&
                l.deactivatedAt == null,
            )
          },
        }
      }
      return { findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

describe('resolveNonclinicalScopeForIdentity', () => {
  it('operators and cross-org are unrestricted', async () => {
    const a = await resolveNonclinicalScopeForIdentity(ds({}), {
      userId: 1,
      orgId: 10,
      orgType: AUD,
      isCrossOrg: false,
      operatorNotImpersonating: true,
    })
    expect(a).toEqual({ kind: 'unrestricted' })
    const b = await resolveNonclinicalScopeForIdentity(ds({}), {
      userId: 1,
      orgId: 10,
      orgType: AUD,
      isCrossOrg: true,
      operatorNotImpersonating: false,
    })
    expect(b).toEqual({ kind: 'unrestricted' })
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
})
