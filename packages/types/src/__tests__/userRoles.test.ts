import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS } from '../featureCatalog.js'
import {
  FEATURE_DEFAULT_ORG_GROUPS,
  IWMS_FEATURE_KEYS,
  buildFeatureDefaultRows,
  defaultFeatureEnabled,
  isIwmsFeatureKey,
  roleKeysForOrg,
  templateRoleKeysForOrgType,
} from '../featureAccessDefaults.js'
import { buildOrgGrantRows } from '../featureAccessGrants.js'
import { ORG_TYPE_BY_KEY } from '../orgTypes.js'
import {
  formatMembershipRoleLabel,
  isPracticeOrgTypeCode,
  orgUsesNonclinicalGrants,
  orgUsesPracticeRoles,
  roleKeysForUser,
} from '../userRoles.js'

const platform = ORG_TYPE_BY_KEY.get('platform')!.code
const aud = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ent = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const network = ORG_TYPE_BY_KEY.get('network')!.code
const support = ORG_TYPE_BY_KEY.get('support_service')!.code
const investor = ORG_TYPE_BY_KEY.get('investor')!.code

describe('userRoles (QVR-261-AC1)', () => {
  it('isPracticeOrgTypeCode', () => {
    expect(isPracticeOrgTypeCode(aud)).toBe(true)
    expect(isPracticeOrgTypeCode(ent)).toBe(true)
    expect(isPracticeOrgTypeCode(network)).toBe(false)
  })

  it('orgUsesNonclinicalGrants', () => {
    expect(orgUsesNonclinicalGrants(aud, false)).toBe(true)
    expect(orgUsesNonclinicalGrants(network, false)).toBe(false)
    expect(orgUsesNonclinicalGrants(network, true)).toBe(true)
  })

  it('orgUsesPracticeRoles separates practices and practice groups from other types', () => {
    expect(orgUsesPracticeRoles(aud, false)).toBe(true)
    expect(orgUsesPracticeRoles(ent, false)).toBe(true)
    expect(orgUsesPracticeRoles(network, true)).toBe(true)
    expect(orgUsesPracticeRoles(network, false)).toBe(false)
    expect(orgUsesPracticeRoles(support, false)).toBe(false)
    expect(orgUsesPracticeRoles(support, true)).toBe(false)
    expect(orgUsesPracticeRoles(investor, false)).toBe(false)
    expect(orgUsesPracticeRoles(platform, false)).toBe(false)
    expect(orgUsesPracticeRoles(platform, true)).toBe(false)
  })

  it('roleKeysForUser platform (unchanged even if isPracticeGroup=true is passed)', () => {
    expect(roleKeysForUser(platform, false, true, false)).toEqual(['platform_admin'])
    expect(roleKeysForUser(platform, false, false, false)).toEqual(['platform_user'])
    expect(roleKeysForUser(platform, true, true, true)).toEqual(['platform_admin'])
    expect(roleKeysForUser(platform, true, false, true)).toEqual(['platform_user'])
  })

  it('roleKeysForUser practice (aud & ent unchanged)', () => {
    expect(roleKeysForUser(aud, false, true, false)).toEqual(['practice_manager'])
    expect(roleKeysForUser(aud, false, false, true)).toEqual(['practice_provider'])
    expect(roleKeysForUser(aud, false, false, false)).toEqual(['practice_pcc'])
    expect(roleKeysForUser(aud, false, true, true)).toEqual([
      'practice_manager',
      'practice_provider',
    ])
    expect(roleKeysForUser(ent, false, false, false)).toEqual(['practice_pcc'])
  })

  it('roleKeysForUser practice group (Network with isPracticeGroup=true)', () => {
    expect(roleKeysForUser(network, true, true, false)).toEqual(['practice_manager'])
    expect(roleKeysForUser(network, true, false, true)).toEqual(['practice_provider'])
    expect(roleKeysForUser(network, true, false, false)).toEqual(['practice_pcc'])
    expect(roleKeysForUser(network, true, true, true)).toEqual([
      'practice_manager',
      'practice_provider',
    ])
  })

  it('roleKeysForUser regular Network and non-practice types unchanged', () => {
    expect(roleKeysForUser(network, false, true, false)).toEqual(['org_admin'])
    expect(roleKeysForUser(network, false, false, false)).toEqual(['org_user'])
    expect(roleKeysForUser(network, false, false, true)).toEqual(['org_user'])
    expect(roleKeysForUser(support, false, true, false)).toEqual(['org_admin'])
    expect(roleKeysForUser(investor, false, false, false)).toEqual(['org_user'])
  })

  it('roleKeysForOrg splits practice groups from regular Networks', () => {
    expect(roleKeysForOrg(platform, false)).toEqual(['platform_admin', 'platform_user'])
    expect(roleKeysForOrg(platform, true)).toEqual(['platform_admin', 'platform_user'])
    expect(roleKeysForOrg(aud, false)).toEqual([
      'practice_manager',
      'practice_provider',
      'practice_pcc',
    ])
    expect(roleKeysForOrg(network, true)).toEqual([
      'practice_manager',
      'practice_provider',
      'practice_pcc',
    ])
    expect(roleKeysForOrg(network, false)).toEqual(['org_admin', 'org_user'])
    expect(roleKeysForOrg(support, false)).toEqual(['org_admin', 'org_user'])
  })

  it('formatMembershipRoleLabel matches web switcher labels for every org kind', () => {
    expect(formatMembershipRoleLabel(network, true, true, false)).toBe('Manager')
    expect(formatMembershipRoleLabel(network, true, false, true)).toBe('Provider')
    expect(formatMembershipRoleLabel(network, true, false, false)).toBe('PCC')
    expect(formatMembershipRoleLabel(network, true, true, true)).toBe('Manager · Provider')
    expect(formatMembershipRoleLabel(aud, false, true, false)).toBe('Manager')
    expect(formatMembershipRoleLabel(aud, false, true, true)).toBe('Manager · Provider')
    expect(formatMembershipRoleLabel(network, false, true, false)).toBe('Admin')
    expect(formatMembershipRoleLabel(network, false, false, false)).toBe('User')
    expect(formatMembershipRoleLabel(platform, false, true, false)).toBe('Admin')
  })
})

describe('practice-group feature access defaults (R2)', () => {
  it('defines IWMS_FEATURE_KEYS and isIwmsFeatureKey', () => {
    expect(IWMS_FEATURE_KEYS).toEqual([
      'operational.facilities.manage',
      'operational.equipment.manage',
      'operational.staff.manage',
    ])
    expect(isIwmsFeatureKey('operational.facilities.manage')).toBe(true)
    expect(isIwmsFeatureKey('operational.equipment.manage')).toBe(true)
    expect(isIwmsFeatureKey('operational.staff.manage')).toBe(true)
    expect(isIwmsFeatureKey('vcp.planner')).toBe(false)
  })

  it('operational.staff.manage defaults ON only for practice_manager and regular-Network org_admin (QVR-152-UNIT-04)', () => {
    expect(defaultFeatureEnabled('practice_manager', 'operational.staff.manage', aud)).toBe(true)
    expect(defaultFeatureEnabled('practice_provider', 'operational.staff.manage', aud)).toBe(false)
    expect(defaultFeatureEnabled('practice_pcc', 'operational.staff.manage', aud)).toBe(false)
    expect(defaultFeatureEnabled('practice_manager', 'operational.staff.manage', ent)).toBe(true)
    expect(defaultFeatureEnabled('practice_manager', 'operational.staff.manage', network)).toBe(
      true,
    )
    expect(defaultFeatureEnabled('practice_provider', 'operational.staff.manage', network)).toBe(
      false,
    )
    expect(defaultFeatureEnabled('practice_pcc', 'operational.staff.manage', network)).toBe(false)
    expect(defaultFeatureEnabled('org_admin', 'operational.staff.manage', network)).toBe(true)
    expect(defaultFeatureEnabled('org_user', 'operational.staff.manage', network)).toBe(false)
    expect(defaultFeatureEnabled('org_admin', 'operational.staff.manage', support)).toBe(false)
    expect(defaultFeatureEnabled('org_user', 'operational.staff.manage', support)).toBe(false)
    expect(defaultFeatureEnabled('org_admin', 'operational.staff.manage', investor)).toBe(false)
    expect(defaultFeatureEnabled('org_user', 'operational.staff.manage', investor)).toBe(false)
    expect(defaultFeatureEnabled('platform_admin', 'operational.staff.manage', platform)).toBe(
      false,
    )
  })

  it('defaultFeatureEnabled matches Network Admin/User minus IWMS without falling through to practice defaults', () => {
    for (const feature of FEATURE_KEYS) {
      const admin = defaultFeatureEnabled('org_admin', feature, network)
      const user = defaultFeatureEnabled('org_user', feature, network)
      const expectedNonAdmin = isIwmsFeatureKey(feature) ? false : user
      expect(defaultFeatureEnabled('practice_manager', feature, network)).toBe(admin)
      expect(defaultFeatureEnabled('practice_provider', feature, network)).toBe(expectedNonAdmin)
      expect(defaultFeatureEnabled('practice_pcc', feature, network)).toBe(expectedNonAdmin)
    }
    // Regression checks against practice-branch fallthrough
    expect(defaultFeatureEnabled('practice_manager', 'org-admin.locations.manage', network)).toBe(
      false,
    )
    expect(defaultFeatureEnabled('practice_manager', 'financial.dashboard.practice', network)).toBe(
      false,
    )
    expect(
      defaultFeatureEnabled('practice_manager', 'financial.dashboard.portfolio', network),
    ).toBe(true)
    expect(
      defaultFeatureEnabled('practice_provider', 'financial.dashboard.portfolio', network),
    ).toBe(true)
    expect(
      defaultFeatureEnabled('practice_manager', 'operational.facilities.manage', network),
    ).toBe(true)
    expect(
      defaultFeatureEnabled('practice_provider', 'operational.facilities.manage', network),
    ).toBe(false)
    expect(defaultFeatureEnabled('practice_pcc', 'operational.equipment.manage', network)).toBe(
      false,
    )
  })

  it('FEATURE_DEFAULT_ORG_GROUPS, templateRoleKeysForOrgType, buildFeatureDefaultRows, and buildOrgGrantRows include practice-group columns', () => {
    expect(FEATURE_DEFAULT_ORG_GROUPS.some((g) => g.id === '1:practice_group')).toBe(true)
    expect(templateRoleKeysForOrgType(network)).toEqual([
      'org_admin',
      'org_user',
      'practice_manager',
      'practice_provider',
      'practice_pcc',
    ])
    expect(templateRoleKeysForOrgType(aud)).toEqual([
      'practice_manager',
      'practice_provider',
      'practice_pcc',
    ])

    const defaults = buildFeatureDefaultRows()
    expect(
      defaults.some(
        (r) =>
          r.orgType === network &&
          r.roleKey === 'practice_manager' &&
          r.featureKey === 'operational.facilities.manage',
      ),
    ).toBe(true)
    expect(
      defaults.some(
        (r) =>
          r.orgType === network &&
          r.roleKey === 'practice_provider' &&
          r.featureKey === 'operational.facilities.manage',
      ),
    ).toBe(false)
    expect(
      defaults.some(
        (r) =>
          r.orgType === network &&
          r.roleKey === 'org_admin' &&
          r.featureKey === 'financial.dashboard.portfolio',
      ),
    ).toBe(true)

    const pgGrants = buildOrgGrantRows(network, true, null)
    const pgRoles = new Set(pgGrants.map((r) => r.roleKey))
    expect([...pgRoles].sort()).toEqual(['practice_manager', 'practice_pcc', 'practice_provider'])
    const pgOperationalOff = buildOrgGrantRows(network, true, {
      clinical: true,
      financial: true,
      operational: false,
    })
    expect(
      pgOperationalOff.find(
        (r) => r.roleKey === 'practice_manager' && r.featureKey === 'org-admin.locations.manage',
      )?.enabled,
    ).toBe(false)
    expect(
      pgOperationalOff.find(
        (r) => r.roleKey === 'practice_manager' && r.featureKey === 'org-admin.users.manage',
      )?.enabled,
    ).toBe(true)
    expect(
      pgOperationalOff.find(
        (r) => r.roleKey === 'practice_manager' && r.featureKey === 'bullseye.viewer',
      )?.enabled,
    ).toBe(true)
    const netGrants = buildOrgGrantRows(network, false, null)
    const netRoles = new Set(netGrants.map((r) => r.roleKey))
    expect([...netRoles].sort()).toEqual(['org_admin', 'org_user'])
  })
})
