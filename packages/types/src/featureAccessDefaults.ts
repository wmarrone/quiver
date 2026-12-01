import { FEATURE_KEYS, productFamilyForFeature, type FeatureKey } from './featureCatalog.js'
import { ORG_TYPES, ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from './orgTypes.js'
import { orgUsesPracticeRoles, type RoleKey } from './userRoles.js'

const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
/** Investor org type code (`key: 'investor'`). */
const INVESTOR_ORG_TYPE = ORG_TYPE_BY_KEY.get('investor')!.code
/** Support service org type code (`key: 'support_service'`). */
const SUPPORT_SERVICE_ORG_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code

/**
 * IWMS feature keys that are Manager-only on practice groups (off for Provider and PCC
 * on rollout and in templates).
 */
export const IWMS_FEATURE_KEYS = [
  'operational.facilities.manage',
  'operational.equipment.manage',
  'operational.staff.manage',
] as const satisfies readonly FeatureKey[]

const IWMS_FEATURE_KEY_SET: ReadonlySet<string> = new Set(IWMS_FEATURE_KEYS)

export function isIwmsFeatureKey(key: string): boolean {
  return IWMS_FEATURE_KEY_SET.has(key)
}

/**
 * Role keys for a given organization's type and practice-group flag, **for Feature Access**
 * (per-org grant rows and template matrix columns).
 *
 * Platform uses `platform_admin` / `platform_user` (see `roleKeysForUser`). Defaults for
 * `platformStandalone` features apply to non-impersonating platform home users (operator shell
 * nav and API). Other customer features still require impersonation for platform operators.
 */
export function roleKeysForOrg(orgType: number, isPracticeGroup: boolean): readonly RoleKey[] {
  if (orgType === PLATFORM_ORG_TYPE_CODE) {
    return ['platform_admin', 'platform_user']
  }
  if (orgUsesPracticeRoles(orgType, isPracticeGroup)) {
    return ['practice_manager', 'practice_provider', 'practice_pcc']
  }
  return ['org_admin', 'org_user']
}

export type FeatureDefaultOrgGroup = {
  readonly id: string
  readonly orgType: number
  readonly isPracticeGroup: boolean
  readonly label: string
}

/**
 * Canonical column groups for the Feature Access defaults matrix and full-table saves.
 * Practice groups share `org_type = 1` (Network) with disjoint `practice_*` role keys.
 */
export const FEATURE_DEFAULT_ORG_GROUPS: readonly FeatureDefaultOrgGroup[] = ORG_TYPES.flatMap(
  (ot): readonly FeatureDefaultOrgGroup[] => {
    const base: FeatureDefaultOrgGroup = {
      id: String(ot.code),
      orgType: ot.code,
      isPracticeGroup: false,
      label: ot.name,
    }
    if (ot.code === NETWORK_ORG_TYPE) {
      return [
        base,
        {
          id: `${ot.code}:practice_group`,
          orgType: ot.code,
          isPracticeGroup: true,
          label: 'Practice group',
        },
      ]
    }
    return [base]
  },
)

/** All template role keys stored in `feature_default` for one `orgType` (both sets on Network). */
export function templateRoleKeysForOrgType(orgType: number): readonly RoleKey[] {
  if (orgType === NETWORK_ORG_TYPE) {
    return [...roleKeysForOrg(orgType, false), ...roleKeysForOrg(orgType, true)]
  }
  return roleKeysForOrg(orgType, false)
}

function isClinicalFeature(feature: FeatureKey): boolean {
  return productFamilyForFeature(feature) === 'clinical'
}

function defaultInvestorFeatureEnabled(role: RoleKey, feature: FeatureKey): boolean {
  if (isClinicalFeature(feature)) return false
  if (feature === 'financial.dashboard.portfolio' || feature.startsWith('vcp.')) {
    return role === 'org_admin' || role === 'org_user'
  }
  return false
}

function defaultSupportServiceFeatureEnabled(role: RoleKey, feature: FeatureKey): boolean {
  if (isClinicalFeature(feature)) return false
  if (feature === 'org-admin.users.manage') return role === 'org_admin'
  if (
    feature === 'operational.facilities.manage' ||
    feature === 'operational.equipment.manage' ||
    feature === 'financial.dashboard.portfolio'
  ) {
    return role === 'org_admin' || role === 'org_user'
  }
  return false
}

function defaultPracticeGroupFeatureEnabled(
  role: 'practice_manager' | 'practice_provider' | 'practice_pcc',
  feature: FeatureKey,
): boolean {
  if (role === 'practice_manager') {
    return defaultFeatureEnabled('org_admin', feature, NETWORK_ORG_TYPE)
  }
  if (isIwmsFeatureKey(feature)) {
    return false
  }
  return defaultFeatureEnabled('org_user', feature, NETWORK_ORG_TYPE)
}

export function defaultFeatureEnabled(
  role: RoleKey,
  feature: FeatureKey,
  orgType: number,
): boolean {
  if (feature === 'cdr.noah-deleted.read') return false
  if (feature === 'bullseye.simulator') {
    return role === 'platform_admin' || role === 'platform_user'
  }
  if (role === 'platform_admin' || role === 'platform_user') {
    return false
  }
  if (
    orgType === NETWORK_ORG_TYPE &&
    (role === 'practice_manager' || role === 'practice_provider' || role === 'practice_pcc')
  ) {
    return defaultPracticeGroupFeatureEnabled(role, feature)
  }
  if (orgType === INVESTOR_ORG_TYPE) {
    return defaultInvestorFeatureEnabled(role, feature)
  }
  if (orgType === SUPPORT_SERVICE_ORG_TYPE) {
    return defaultSupportServiceFeatureEnabled(role, feature)
  }
  if (feature.startsWith('vcp.')) return true
  if (feature === 'org-admin.users.manage') {
    return role === 'org_admin' || role === 'practice_manager'
  }
  if (feature === 'org-admin.locations.manage') return role === 'practice_manager'
  if (feature === 'cdr.clinical-review.read' || feature === 'bullseye.viewer') {
    return (
      role === 'practice_manager' ||
      role === 'practice_provider' ||
      role === 'practice_pcc' ||
      role === 'org_admin' ||
      role === 'org_user'
    )
  }
  if (feature === 'financial.dashboard.practice') {
    return role === 'practice_manager' || role === 'practice_provider' || role === 'practice_pcc'
  }
  if (feature === 'financial.dashboard.portfolio') {
    return role === 'org_admin' || role === 'org_user'
  }
  if (feature === 'operational.facilities.manage' || feature === 'operational.equipment.manage') {
    return role === 'practice_manager' || role === 'org_admin' || role === 'org_user'
  }
  if (feature === 'operational.staff.manage') {
    return role === 'practice_manager' || role === 'org_admin'
  }
  return false
}

export type FeatureDefaultRow = {
  orgType: number
  roleKey: RoleKey
  featureKey: FeatureKey
  enabled: boolean
}

/** Rows with `enabled: true` only (absence in DB means disabled). */
export function buildFeatureDefaultRows(): readonly FeatureDefaultRow[] {
  const out: FeatureDefaultRow[] = []
  for (const group of FEATURE_DEFAULT_ORG_GROUPS) {
    for (const role of roleKeysForOrg(group.orgType, group.isPracticeGroup)) {
      for (const feature of FEATURE_KEYS) {
        if (defaultFeatureEnabled(role, feature, group.orgType)) {
          out.push({ orgType: group.orgType, roleKey: role, featureKey: feature, enabled: true })
        }
      }
    }
  }
  return out
}
