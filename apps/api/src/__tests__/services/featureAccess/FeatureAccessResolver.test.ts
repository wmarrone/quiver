import { type DataSource, type EntityTarget } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { OrgFeatureGrant } from '../../../entities/OrgFeatureGrant'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../testPrincipal'

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code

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

type GrantRow = { orgId: number; roleKey: string; featureKey: string; enabled: boolean }

function makeDataSource(grants: GrantRow[]): DataSource {
  return {
    getRepository: (e: EntityTarget<object>) => {
      if (e === OrgFeatureGrant) {
        return {
          find: async (opts: { where: Record<string, unknown> }) =>
            grants.filter((row) => {
              for (const [k, v] of Object.entries(opts.where)) {
                if (k === 'roleKey') {
                  if (!matchesRoleKey(v, row.roleKey)) return false
                  continue
                }
                if (k === 'enabled' && row.enabled !== v) return false
                if ((row as Record<string, unknown>)[k] !== v) return false
              }
              return true
            }),
        }
      }
      throw new Error(`unexpected entity ${String(e)}`)
    },
  } as unknown as DataSource
}

describe('FeatureAccessResolver', () => {
  it('grants from the acting user org checklist', async () => {
    const ds = makeDataSource([
      { orgId: 10, roleKey: 'practice_manager', featureKey: 'bullseye.viewer', enabled: true },
    ])
    const p = testPrincipal({
      userId: 1,
      orgId: 10,
      orgType: practiceType,
      isAdmin: true,
      roleKeys: ['practice_manager'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('bullseye.viewer')).toBe(true)
    expect(await r.isFeatureEnabled('vcp.calculator')).toBe(false)
  })

  it('ignores the target org when cross-org — B is not a visitor deny', async () => {
    const ds = makeDataSource([
      { orgId: 1, roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: true },
      { orgId: 2, roleKey: 'org_admin', featureKey: 'bullseye.viewer', enabled: false },
    ])
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: networkType,
      isAdmin: true,
      roleKeys: ['org_admin'],
      effectiveOrgId: 2,
      effectiveOrgType: practiceType,
      isCrossOrg: true,
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('bullseye.viewer')).toBe(true)
  })

  it('operator resolves from real grants, not a short-circuit', async () => {
    const ds = makeDataSource([
      { orgId: 1, roleKey: 'platform_admin', featureKey: 'org-admin.users.manage', enabled: true },
      { orgId: 1, roleKey: 'platform_admin', featureKey: 'bullseye.simulator', enabled: true },
    ])
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 0,
      isAdmin: true,
      roleKeys: ['platform_admin'],
      homeOrgType: 0,
      homeIsAdmin: true,
    })
    const r = new FeatureAccessResolver(ds, p)
    const access = await r.getAccess()
    expect(access.features).toContain('org-admin.users.manage')
    expect(access.features).toContain('bullseye.simulator')
  })

  it('any matching role grant enables the feature', async () => {
    const ds = makeDataSource([
      { orgId: 3, roleKey: 'practice_provider', featureKey: 'cdr.clinical-review.read', enabled: true },
    ])
    const p = testPrincipal({
      userId: 2,
      orgId: 3,
      orgType: practiceType,
      isAdmin: true,
      isProvider: true,
      roleKeys: ['practice_manager', 'practice_provider'],
    })
    const r = new FeatureAccessResolver(ds, p)
    expect(await r.isFeatureEnabled('cdr.clinical-review.read')).toBe(true)
  })
})
