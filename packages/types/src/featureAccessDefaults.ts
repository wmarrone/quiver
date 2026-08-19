import { FEATURE_KEYS, type FeatureKey } from './featureCatalog.js'
import { productFamilyForFeature } from './featureCatalog.js'
import { ORG_TYPES } from './orgTypes.js'
import { PLATFORM_ORG_TYPE_CODE } from './orgTypes.js'
import { type RoleKey } from './userRoles.js'

/**
 * Role keys that can appear for a given organization type code, **for feature defaults**
 * (Feature Access admin matrix columns).
 *
 * Platform uses `platform_admin` / `platform_user` (see `roleKeysForUser`). Defaults for
 * `platformStandalone` features apply to non-impersonating platform home users (operator shell
 * nav and API). Other customer features still require impersonation for platform operators.
 */
export function roleKeysForOrgType(orgType: number): readonly RoleKey[] {
  if (orgType === PLATFORM_ORG_TYPE_CODE) {
    return ['platform_admin', 'platform_user']
  }
  if (orgType === 2 || orgType === 3) {
    return ['practice_manager', 'practice_provider', 'practice_pcc']
  }
  return ['org_admin', 'org_user']
}

/** Investor org type code (`key: 'investor'`). */
const INVESTOR_ORG_TYPE = 7
/** Support service org type code (`key: 'support_service'`). */
const SUPPORT_SERVICE_ORG_TYPE = 5

function isClinicalFeature(feature: FeatureKey): boolean {
  return productFamilyForFeature(feature) === 'clinical'
}

export function defaultFeatureEnabled(role: RoleKey, feature: FeatureKey, orgType: number): boolean {
  if (feature === 'bullseye.simulator') {
    return role === 'platform_admin' || role === 'platform_user'
  }
  if (role === 'platform_admin' || role === 'platform_user') {
    return false
  }

  // Investors: business-read only — no clinical tooling by default.
  if (orgType === INVESTOR_ORG_TYPE) {
    if (isClinicalFeature(feature)) {
      return false
    }
    if (feature === 'financial.dashboard.portfolio') {
      return role === 'org_admin' || role === 'org_user'
    }
    if (feature.startsWith('acquisitions.') || feature.startsWith('vcp.')) {
      return role === 'org_admin' || role === 'org_user'
    }
    return false
  }

  // Support service partners: business subset (ops / org-admin), no clinical by default.
  if (orgType === SUPPORT_SERVICE_ORG_TYPE) {
    if (isClinicalFeature(feature)) {
      return false
    }
    if (feature === 'org-admin.users.manage') {
      return role === 'org_admin'
    }
    if (feature === 'operational.facilities.manage' || feature === 'operational.equipment.manage') {
      return role === 'org_admin' || role === 'org_user'
    }
    if (feature === 'financial.dashboard.portfolio') {
      return role === 'org_admin' || role === 'org_user'
    }
    return false
  }

  if (feature.startsWith('acquisitions.') || feature.startsWith('vcp.')) {
    return true
  }
  if (feature === 'org-admin.users.manage') {
    return role === 'org_admin' || role === 'practice_manager'
  }
  if (feature === 'org-admin.locations.manage') {
    return role === 'practice_manager'
  }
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
  for (const ot of ORG_TYPES) {
    for (const role of roleKeysForOrgType(ot.code)) {
      for (const feature of FEATURE_KEYS) {
        if (defaultFeatureEnabled(role, feature, ot.code)) {
          out.push({ orgType: ot.code, roleKey: role, featureKey: feature, enabled: true })
        }
      }
    }
  }
  return out
}
