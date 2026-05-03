import { type DataSource, type EntityTarget } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { AppDefault } from '../../../entities/AppDefault'
import { FeatureDefault } from '../../../entities/FeatureDefault'
import { OrgAppOverride } from '../../../entities/OrgAppOverride'
import { OrgFeatureOverride } from '../../../entities/OrgFeatureOverride'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import type { Principal } from '../../../types/principal'
import { ORG_TYPE_BY_KEY } from '@quiver/types'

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

type AppDefRow = { orgType: number; roleKey: string; appKey: string; enabled: boolean }
type FeatDefRow = { orgType: number; roleKey: string; featureKey: string; enabled: boolean }
type AppOvrRow = { orgId: number; roleKey: string; appKey: string; enabled: boolean }
type FeatOvrRow = { orgId: number; roleKey: string; featureKey: string; enabled: boolean }

function makeDataSource(stores: {
  appDefaults: AppDefRow[]
  featureDefaults: FeatDefRow[]
  appOverrides: AppOvrRow[]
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
      if (e === AppDefault) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            findMatching(stores.appDefaults as unknown as Record<string, unknown>[], opts.where),
        }
      }
      if (e === FeatureDefault) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            findMatching(
              stores.featureDefaults as unknown as Record<string, unknown>[],
              opts.where,
            ),
        }
      }
      if (e === OrgAppOverride) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            findMatching(stores.appOverrides as unknown as Record<string, unknown>[], opts.where),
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
  return {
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
  }
}

describe('FeatureAccessResolver', () => {
  it('platform admin short-circuits to all apps and features', async () => {
    const ds = makeDataSource({
      appDefaults: [],
      featureDefaults: [],
      appOverrides: [],
      featureOverrides: [],
    })
    const p = basePrincipal({
      isAdmin: true,
      orgType: platformType,
      effectiveOrgType: practiceType,
      effectiveOrgId: 99,
    })
    const r = new FeatureAccessResolver(ds, p)
    const access = await r.getAccess()
    expect(access.apps).toContain('platform-admin')
    expect(access.apps).toContain('acquisitions')
    expect(access.features).toContain('platform-admin.orgs.manage')
    expect(await r.isAppEnabled('org-admin')).toBe(true)
  })

  it('resolves from defaults when no overrides', async () => {
    const ds = makeDataSource({
      appDefaults: [
        { orgType: practiceType, roleKey: 'practice_manager', appKey: 'org-admin', enabled: true },
      ],
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'org-admin.users.manage',
          enabled: true,
        },
      ],
      appOverrides: [],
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
    expect(await r.isAppEnabled('org-admin')).toBe(true)
    expect(await r.isFeatureEnabled('org-admin.users.manage')).toBe(true)
  })

  it('role-specific override enabled wins over default disabled (no default row)', async () => {
    const ds = makeDataSource({
      appDefaults: [],
      featureDefaults: [],
      appOverrides: [{ orgId: 1, roleKey: 'org_user', appKey: 'acquisitions', enabled: true }],
      featureOverrides: [],
    })
    const p = basePrincipal({
      effectiveOrgId: 1,
      effectiveOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
      roleKeys: ['org_user'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isAppEnabled('acquisitions')).toBe(true)
  })

  it('enabled wins among conflicting role-specific overrides', async () => {
    const ds = makeDataSource({
      appDefaults: [],
      featureDefaults: [],
      appOverrides: [
        { orgId: 1, roleKey: 'practice_manager', appKey: 'acquisitions', enabled: false },
        { orgId: 1, roleKey: 'practice_provider', appKey: 'acquisitions', enabled: true },
      ],
      featureOverrides: [],
    })
    const p = basePrincipal({
      effectiveOrgId: 1,
      effectiveOrgType: practiceType,
      roleKeys: ['practice_manager', 'practice_provider'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isAppEnabled('acquisitions')).toBe(true)
  })

  it('wildcard override applies when no role-specific row', async () => {
    const ds = makeDataSource({
      appDefaults: [],
      featureDefaults: [],
      appOverrides: [{ orgId: 1, roleKey: '*', appKey: 'org-admin', enabled: true }],
      featureOverrides: [],
    })
    const p = basePrincipal({
      effectiveOrgId: 1,
      effectiveOrgType: ORG_TYPE_BY_KEY.get('network')!.code,
      roleKeys: ['org_user'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isAppEnabled('org-admin')).toBe(true)
  })

  it('feature is disabled when parent app is disabled', async () => {
    const ds = makeDataSource({
      appDefaults: [],
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'org-admin.users.manage',
          enabled: true,
        },
      ],
      appOverrides: [],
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
    expect(await r.isAppEnabled('org-admin')).toBe(false)
    expect(await r.isFeatureEnabled('org-admin.users.manage')).toBe(false)
  })

  it('caches feature resolution (second call does not query again)', async () => {
    const stores = {
      appDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          appKey: 'acquisitions',
          enabled: true,
        },
      ],
      featureDefaults: [
        {
          orgType: practiceType,
          roleKey: 'practice_manager',
          featureKey: 'acquisitions.summary',
          enabled: true,
        },
      ],
      appOverrides: [],
      featureOverrides: [],
    }
    const findSpy = vi.fn()
    const ds = {
      getRepository: (e: EntityTarget<object>) => {
        if (e === AppDefault) {
          return {
            find: async (opts: { where: Record<string, unknown> }) => {
              findSpy('AppDefault', opts)
              return stores.appDefaults.filter((row) => {
                return (
                  row.orgType === opts.where.orgType &&
                  row.appKey === opts.where.appKey &&
                  matchesRoleKey(opts.where.roleKey, row.roleKey) &&
                  row.enabled === opts.where.enabled
                )
              })
            },
          }
        }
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
        if (e === OrgAppOverride) {
          return {
            find: async (opts: { where: Record<string, unknown> }) => {
              findSpy('OrgAppOverride', opts)
              return []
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
})
