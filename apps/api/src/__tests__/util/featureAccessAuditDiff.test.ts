import { describe, expect, it } from 'vitest'
import {
  diffAppDefaults,
  diffFeatureDefaults,
  diffOrgAppOverrides,
  type AppDefaultAuditRow,
  type FeatureDefaultAuditRow,
  type OrgAppOverrideAuditRow,
} from '../../util/featureAccessAuditDiff'

describe('featureAccessAuditDiff', () => {
  it('diffAppDefaults: added, removed, changed, no-op', () => {
    const before: AppDefaultAuditRow[] = [
      { orgType: 1, roleKey: 'org_admin', appKey: 'acquisitions', enabled: true },
      { orgType: 1, roleKey: 'org_admin', appKey: 'org-admin', enabled: false },
    ]
    const after: AppDefaultAuditRow[] = [
      { orgType: 1, roleKey: 'org_admin', appKey: 'acquisitions', enabled: false },
      { orgType: 1, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
    ]
    const d = diffAppDefaults(before, after)
    expect(d.added).toEqual([
      { orgType: 1, roleKey: 'org_user', appKey: 'acquisitions', enabled: true },
    ])
    expect(d.removed).toEqual([
      { orgType: 1, roleKey: 'org_admin', appKey: 'org-admin', enabled: false },
    ])
    expect(d.changed).toEqual([
      {
        orgType: 1,
        roleKey: 'org_admin',
        appKey: 'acquisitions',
        enabled: false,
        previousEnabled: true,
        newEnabled: false,
      },
    ])
    expect(d.truncated).toBeUndefined()
  })

  it('diffAppDefaults: no-op when before and after identical', () => {
    const rows: AppDefaultAuditRow[] = [
      { orgType: 2, roleKey: 'practice_manager', appKey: 'org-admin', enabled: true },
    ]
    const d = diffAppDefaults(rows, rows)
    expect(d.added).toEqual([])
    expect(d.changed).toEqual([])
    expect(d.removed).toEqual([])
  })

  it('diffOrgAppOverrides: wildcard * is a distinct key', () => {
    const before: OrgAppOverrideAuditRow[] = [
      { roleKey: 'org_admin', appKey: 'acquisitions', enabled: false },
    ]
    const after: OrgAppOverrideAuditRow[] = [
      { roleKey: '*', appKey: 'acquisitions', enabled: true },
    ]
    const d = diffOrgAppOverrides(before, after)
    expect(d.added).toEqual([{ roleKey: '*', appKey: 'acquisitions', enabled: true }])
    expect(d.removed).toEqual([{ roleKey: 'org_admin', appKey: 'acquisitions', enabled: false }])
    expect(d.changed).toEqual([])
  })

  it('diffAppDefaults: truncates added list at maxPerList', () => {
    const before: AppDefaultAuditRow[] = []
    const after: AppDefaultAuditRow[] = Array.from({ length: 250 }, (_, i) => ({
      orgType: i,
      roleKey: 'org_admin',
      appKey: 'acquisitions',
      enabled: true,
    }))
    const d = diffAppDefaults(before, after, 200)
    expect(d.truncated).toBe(true)
    expect(d.added.length).toBe(200)
    expect(d.changed).toEqual([])
    expect(d.removed).toEqual([])
  })

  it('diffFeatureDefaults: changed includes previous and new enabled', () => {
    const before: FeatureDefaultAuditRow[] = [
      { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: true },
    ]
    const after: FeatureDefaultAuditRow[] = [
      { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: false },
    ]
    const d = diffFeatureDefaults(before, after)
    expect(d.changed).toEqual([
      {
        orgType: 1,
        roleKey: 'org_admin',
        featureKey: 'org-admin.users.manage',
        enabled: false,
        previousEnabled: true,
        newEnabled: false,
      },
    ])
  })
})
