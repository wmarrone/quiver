import { describe, expect, it } from 'vitest'
import {
  diffFeatureDefaults,
  diffOrgFeatureOverrides,
  type FeatureDefaultAuditRow,
  type OrgFeatureOverrideAuditRow,
} from '../../util/featureAccessAuditDiff'

describe('featureAccessAuditDiff', () => {
  it('diffFeatureDefaults: added, removed, changed, no-op', () => {
    const before: FeatureDefaultAuditRow[] = [
      { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: true },
      { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: false },
    ]
    const after: FeatureDefaultAuditRow[] = [
      { orgType: 1, roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: false },
      { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
    ]
    const d = diffFeatureDefaults(before, after)
    expect(d.added).toEqual([
      { orgType: 1, roleKey: 'org_user', featureKey: 'vcp.calculator', enabled: true },
    ])
    expect(d.changed).toEqual([
      {
        orgType: 1,
        roleKey: 'org_admin',
        featureKey: 'vcp.calculator',
        enabled: false,
        previousEnabled: true,
        newEnabled: false,
      },
    ])
    expect(d.removed).toEqual([
      { orgType: 1, roleKey: 'org_admin', featureKey: 'org-admin.users.manage', enabled: false },
    ])
  })

  it('diffFeatureDefaults: no-op when before and after identical', () => {
    const rows: FeatureDefaultAuditRow[] = [
      {
        orgType: 2,
        roleKey: 'practice_manager',
        featureKey: 'org-admin.users.manage',
        enabled: true,
      },
    ]
    const d = diffFeatureDefaults(rows, rows)
    expect(d.added).toEqual([])
    expect(d.changed).toEqual([])
    expect(d.removed).toEqual([])
  })

  it('diffOrgFeatureOverrides: wildcard * is a distinct key', () => {
    const before: OrgFeatureOverrideAuditRow[] = [
      { roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: false },
    ]
    const after: OrgFeatureOverrideAuditRow[] = [
      { roleKey: '*', featureKey: 'vcp.calculator', enabled: true },
    ]
    const d = diffOrgFeatureOverrides(before, after)
    expect(d.added).toEqual([{ roleKey: '*', featureKey: 'vcp.calculator', enabled: true }])
    expect(d.removed).toEqual([
      { roleKey: 'org_admin', featureKey: 'vcp.calculator', enabled: false },
    ])
    expect(d.changed).toEqual([])
  })

  it('diffFeatureDefaults: truncates added list at maxPerList', () => {
    const before: FeatureDefaultAuditRow[] = []
    const after: FeatureDefaultAuditRow[] = Array.from({ length: 250 }, (_, i) => ({
      orgType: 1,
      roleKey: `org_user_${i}`,
      featureKey: 'vcp.calculator',
      enabled: true,
    }))
    const d = diffFeatureDefaults(before, after, 200)
    expect(d.truncated).toBe(true)
    expect(d.added.length).toBe(200)
  })
})
