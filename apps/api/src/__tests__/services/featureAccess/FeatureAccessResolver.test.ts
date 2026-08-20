import { describe, expect, it } from 'vitest'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../testPrincipal'
import { makeGrantDataSource } from './grantDataSource'

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const networkType = ORG_TYPE_BY_KEY.get('network')!.code

describe('FeatureAccessResolver', () => {
  it('grants from the acting user org checklist', async () => {
    const ds = makeGrantDataSource([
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
    const ds = makeGrantDataSource([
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
    const ds = makeGrantDataSource([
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
    const ds = makeGrantDataSource([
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
