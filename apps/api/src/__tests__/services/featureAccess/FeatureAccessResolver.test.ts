import { type DataSource, type EntityTarget } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { FeatureDefault } from '../../../entities/FeatureDefault'
import { OrgFeatureOverride } from '../../../entities/OrgFeatureOverride'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import type { Principal } from '../../../types/principal'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../testPrincipal'

const platformType = ORG_TYPE_BY_KEY.get('platform')!.code
const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

function isInOperator(v: unknown): v is { _type: string; _value: unknown[] } {
  return (
    v != null &&
    typeof v === 'object' &&
    '_type' in v &&
    (v as { _type: string })._type === 'in' &&
    '_value' in v &&
    Array.isArray((v as { _value: unknown })._value)
  )
}

function matchesRoleKey(whereRoleKey: unknown, rowRoleKey: string): boolean {
  if (isInOperator(whereRoleKey)) {
    return (whereRoleKey._value as string[]).includes(rowRoleKey)
  }
  return whereRoleKey === rowRoleKey
}

type FeatDefRow = { orgType: number; roleKey: string; featureKey: string; enabled: boolean }
type FeatOvrRow = { orgId: number; roleKey: string; featureKey: string; enabled: boolean }

function makeDataSource(stores: {
  featureDefaults: FeatDefRow[]
  featureOverrides: FeatOvrRow[]
}): DataSource {
  const findMatching = <T extends Record<string, unknown>>(
    rows: T[],
    where: Record<string, unknown>,
  ): T[] => {
    return rows.filter((row) => {
      for (const [k, v] of Object.entries(where)) {
        if (k === 'roleKey') {
          if (!matchesRoleKey(v, row.roleKey as string)) {
            return false
          }
          continue
        }
        if (
          k === 'enabled' &&
          typeof v === 'boolean' &&
          (row as { enabled?: boolean }).enabled !== v
        ) {
          return false
        }
        if ((row as Record<string, unknown>)[k] !== v) {
          return false
        }
      }
      return true
    })
  }

  return {
    getRepository: (e: EntityTarget<object>) => {
      if (e === FeatureDefault) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            findMatching(
              stores.featureDefaults as unknown as Record<string, unknown>[],
              opts.where,
            ),
        }
      }
      if (e === OrgFeatureOverride) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            findMatching(
              stores.featureOverrides as unknown as Record<string, unknown>[],
              opts.where,
            ),
        }
      }
      throw new Error(`unexpected entity ${String(e)}`)
    },
  } as unknown as DataSource
}

function basePrincipal(overrides: Partial<Principal>): Principal {
  return testPrincipal({
    userId: 1,
    orgId: 10,
    orgSlug: 'home',
    isAdmin: false,
    isProvider: false,
    roleKeys: ['org_user'],
    orgType: ORG_TYPE_BY_KEY.get('network')!.code,
    effectiveOrgId: 10,
    effectiveOrgSlug: 'home',
    effectiveOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
    isCrossOrg: false,
    canAccessPhi: true,
    ...overrides,
  })
}

describe('FeatureAccessResolver', () => {
  it('operator session returns only enabled platformStandalone features', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: platformType,
          roleKey: 'platform_admin',
          featureKey: 'bullseye.simulator',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'plat',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['platform_admin'],
      orgType: platformType,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'plat',
      effectiveOrgType: platformType,
      homeUserId: 1,
      homeOrgId: 1,
      homeOrgSlug: 'plat',
      homeOrgType: platformType,
      homeIsAdmin: true,
      homeIsProvider: false,
      homeRoleKeys: ['platform_admin'],
      actingAsUserId: null,
    })
    const r = new FeatureAccessResolver(ds, p)
    const access = await r.getAccess()
    expect(access.features).toEqual(['bullseye.simulator'])
    expect(await r.isFeatureEnabled('acquisitions.summary')).toBe(false)
    expect(await r.isFeatureEnabled('org-admin.users.manage')).toBe(false)
  })

  it('operator resolves standalone acquisitions when enabled in defaults', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: platformType,
          roleKey: 'platform_admin',
          featureKey: 'acquisitions.summary',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'plat',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['platform_admin'],
      orgType: platformType,
      effectiveOrgId: 1,
      effectiveOrgSlug: 'plat',
      effectiveOrgType: platformType,
      homeOrgType: platformType,
      homeIsAdmin: true,
      actingAsUserId: null,
    })
    const r = new FeatureAccessResolver(ds, p)
    const access = await r.getAccess()
    expect(access.features).toContain('acquisitions.summary')
  })

  it('impersonating operator resolves features for the target (not as operator)', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'acquisitions.summary',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    // Principal has been rebuilt onto the impersonation target; actingAsUserId
    // disables the operator short-circuit and lets customer rules apply.
    const p = testPrincipal({
      userId: 42,
      orgId: 200,
      orgSlug: 'acme',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['practice_manager'],
      orgType: practiceType,
      effectiveOrgId: 200,
      effectiveOrgSlug: 'acme',
      effectiveOrgType: practiceType,
      homeUserId: 1,
      homeOrgId: 100,
      homeOrgSlug: 'plat',
      homeOrgType: platformType,
      homeIsAdmin: true,
      actingAsUserId: 42,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('acquisitions.summary')).toBe(true)
    const access = await r.getAccess()
    expect(access.features).toContain('acquisitions.summary')
  })

  it('resolves from feature defaults when no overrides', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'org-admin.users.manage',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    const p = basePrincipal({
      isAdmin: true,
      orgType: practiceType,
      effectiveOrgType: practiceType,
      effectiveOrgId: 1,
      roleKeys: ['practice_manager'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('org-admin.users.manage')).toBe(true)
  })

  it('role-specific feature override enabled wins over default disabled (no default row)', async () => {
    const ds = makeDataSource({
      featureDefaults: [],
      featureOverrides: [
        { orgId: 1, roleKey: 'org_user', featureKey: 'acquisitions.summary', enabled: true },
      ],
    })
    const p = basePrincipal({
      effectiveOrgId: 1,
      effectiveOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
      roleKeys: ['org_user'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('acquisitions.summary')).toBe(true)
  })

  it('enabled wins among conflicting role-specific feature overrides', async () => {
    const ds = makeDataSource({
      featureDefaults: [],
      featureOverrides: [
        {
          orgId: 1,
          roleKey: 'practice_manager',
          featureKey: 'acquisitions.summary',
          enabled: false,
        },
        {
          orgId: 1,
          roleKey: 'practice_provider',
          featureKey: 'acquisitions.summary',
          enabled: true,
        },
      ],
    })
    const p = basePrincipal({
      effectiveOrgId: 1,
      effectiveOrgType: practiceType,
      roleKeys: ['practice_manager', 'practice_provider'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('acquisitions.summary')).toBe(true)
  })

  it('wildcard feature override applies when no role-specific row', async () => {
    const ds = makeDataSource({
      featureDefaults: [],
      featureOverrides: [
        { orgId: 1, roleKey: '*', featureKey: 'org-admin.users.manage', enabled: true },
      ],
    })
    const p = basePrincipal({
      effectiveOrgId: 1,
      effectiveOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
      roleKeys: ['org_user'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('org-admin.users.manage')).toBe(true)
  })

  it('no default row means feature off', async () => {
    const ds = makeDataSource({
      featureDefaults: [],
      featureOverrides: [],
    })
    const p = basePrincipal({
      isAdmin: true,
      orgType: practiceType,
      effectiveOrgType: practiceType,
      effectiveOrgId: 1,
      roleKeys: ['practice_manager'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('org-admin.users.manage')).toBe(false)
  })

  it('caches feature resolution (second call does not query again)', async () => {
    const stores = {
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'acquisitions.summary',
          enabled: true,
        },
      ],
      featureOverrides: [] as FeatOvrRow[],
    }
    const findSpy = vi.fn()
    const ds = {
      getRepository: (e: EntityTarget<object>) => {
        if (e === FeatureDefault) {
          return {
            find: async (opts: { where: Record<string, unknown> }) => {
              findSpy('FeatureDefault', opts)
              return stores.featureDefaults.filter((row) => {
                return (
                  row.orgType === opts.where.orgType &&
                  row.featureKey === opts.where.featureKey &&
                  matchesRoleKey(opts.where.roleKey, row.roleKey) &&
                  row.enabled === opts.where.enabled
                )
              })
            },
          }
        }
        if (e === OrgFeatureOverride) {
          return {
            find: async (opts: { where: Record<string, unknown> }) => {
              findSpy('OrgFeatureOverride', opts)
              return []
            },
          }
        }
        throw new Error('unexpected')
      },
    } as unknown as DataSource

    const p = basePrincipal({
      isAdmin: true,
      orgType: practiceType,
      effectiveOrgType: practiceType,
      effectiveOrgId: 1,
      roleKeys: ['practice_manager'],
    })
    const r = new FeatureAccessResolver(ds, p)
    await r.isFeatureEnabled('acquisitions.summary')
    await r.isFeatureEnabled('acquisitions.summary')
    const featureDefaultCalls = findSpy.mock.calls.filter((c) => c[0] === 'FeatureDefault')
    expect(featureDefaultCalls.length).toBe(1)
  })

  const networkType = ORG_TYPE_BY_KEY.get('network')!.code
  const investorType = ORG_TYPE_BY_KEY.get('investor')!.code

  it('cross-org uses home org type defaults, not the practice type', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: networkType,
          roleKey: 'org_admin',
          featureKey: 'cdr.clinical-review.read',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    const p = basePrincipal({
      orgId: 10,
      orgType: networkType,
      roleKeys: ['org_admin'],
      effectiveOrgId: 20,
      effectiveOrgSlug: 'clinic',
      effectiveOrgType: practiceType,
      isCrossOrg: true,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('cdr.clinical-review.read')).toBe(true)
  })

  it('cross-org home-org wildcard deny keeps clinical off for network admin', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: networkType,
          roleKey: 'org_admin',
          featureKey: 'cdr.clinical-review.read',
          enabled: true,
        },
      ],
      featureOverrides: [
        { orgId: 10, roleKey: '*', featureKey: 'cdr.clinical-review.read', enabled: false },
      ],
    })
    const p = basePrincipal({
      orgId: 10,
      orgType: networkType,
      roleKeys: ['org_admin'],
      effectiveOrgId: 20,
      effectiveOrgType: practiceType,
      isCrossOrg: true,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('cdr.clinical-review.read')).toBe(false)
  })

  it('cross-org home-org wildcard override enables clinical for network admin', async () => {
    const ds = makeDataSource({
      featureDefaults: [],
      featureOverrides: [
        { orgId: 10, roleKey: '*', featureKey: 'cdr.clinical-review.read', enabled: true },
      ],
    })
    const p = basePrincipal({
      orgId: 10,
      orgType: networkType,
      roleKeys: ['org_admin'],
      effectiveOrgId: 20,
      effectiveOrgType: practiceType,
      isCrossOrg: true,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('cdr.clinical-review.read')).toBe(true)
  })

  it('cross-org investor does not get clinical from practice defaults', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'cdr.clinical-review.read',
          enabled: true,
        },
        {
          orgType: investorType,
          roleKey: 'org_admin',
          featureKey: 'financial.dashboard.portfolio',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    const p = basePrincipal({
      orgId: 30,
      orgType: investorType,
      roleKeys: ['org_admin'],
      effectiveOrgId: 20,
      effectiveOrgType: practiceType,
      isCrossOrg: true,
      canAccessPhi: false,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('cdr.clinical-review.read')).toBe(false)
    expect(await r.isFeatureEnabled('financial.dashboard.portfolio')).toBe(true)
  })

  it('target org deny override is a kill switch when cross-org', async () => {
    const ds = makeDataSource({
      featureDefaults: [],
      featureOverrides: [
        { orgId: 10, roleKey: '*', featureKey: 'bullseye.viewer', enabled: true },
        { orgId: 20, roleKey: '*', featureKey: 'bullseye.viewer', enabled: false },
      ],
    })
    const p = basePrincipal({
      orgId: 10,
      orgType: networkType,
      roleKeys: ['org_admin'],
      effectiveOrgId: 20,
      effectiveOrgType: practiceType,
      isCrossOrg: true,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('bullseye.viewer')).toBe(false)
  })

  it('impersonation cross-org uses the target user home org, not Platform', async () => {
    const ds = makeDataSource({
      featureDefaults: [
        {
          orgType: networkType,
          roleKey: 'org_admin',
          featureKey: 'operational.facilities.manage',
          enabled: true,
        },
      ],
      featureOverrides: [],
    })
    const p = testPrincipal({
      userId: 42,
      orgId: 10,
      orgSlug: 'net',
      isAdmin: true,
      isProvider: false,
      roleKeys: ['org_admin'],
      orgType: networkType,
      effectiveOrgId: 20,
      effectiveOrgSlug: 'clinic',
      effectiveOrgType: practiceType,
      isCrossOrg: true,
      canAccessPhi: true,
      homeUserId: 1,
      homeOrgId: 1,
      homeOrgSlug: 'plat',
      homeOrgType: platformType,
      homeIsAdmin: true,
      actingAsUserId: 42,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('operational.facilities.manage')).toBe(true)
  })
})
