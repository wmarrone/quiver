import { FEATURE_KEYS, type FeatureKey } from './featureCatalog.js'
import { ORG_TYPES } from './orgTypes.js'
import { PLATFORM_ORG_TYPE_CODE } from './orgTypes.js'
import { type RoleKey } from './userRoles.js'

/**
 * Role keys that can appear for a given organization type code, **for feature defaults**.
 * The Platform org has no customer feature defaults (operators are gated by `isOperator`,
 * not by feature flags), so we deliberately return an empty list for the platform code.
 */
export function roleKeysForOrgType(orgType: number): readonly RoleKey[] {
  if (orgType === PLATFORM_ORG_TYPE_CODE) {
    return []
  }
  if (orgType === 2 || orgType === 3) {
    return ['practice_manager', 'practice_provider', 'practice_pcc']
  }
  return ['org_admin', 'org_user']
}

function defaultFeatureEnabled(role: RoleKey, feature: FeatureKey): boolean {
  if (feature.startsWith('acquisitions.')) {
    return true
  }
  if (feature === 'org-admin.users.manage') {
    return role === 'org_admin' || role === 'practice_manager'
  }
  if (feature === 'org-admin.locations.manage') {
    return role === 'practice_manager'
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
        if (defaultFeatureEnabled(role, feature)) {
          out.push({ orgType: ot.code, roleKey: role, featureKey: feature, enabled: true })
        }
      }
    }
  }
  return out
}
