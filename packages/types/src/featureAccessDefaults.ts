import { FEATURE_KEYS, type FeatureKey } from './featureCatalog.js'
import { ORG_TYPES } from './orgTypes.js'
import { PLATFORM_ORG_TYPE_CODE } from './orgTypes.js'
import { type RoleKey } from './userRoles.js'

/**
 * Role keys that can appear for a given organization type code, **for feature defaults**
 * (Feature Access admin matrix columns).
 *
 * Platform uses `platform_admin` / `platform_user` (see `roleKeysForUser`). Note: API
 * resolution still bypasses the catalog for non-impersonating platform *operators*; defaults
 * for those roles matter for consistency and if policy changes, while `platform_user` rows
 * are used for non-admin home users in the platform org.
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

function defaultFeatureEnabled(role: RoleKey, feature: FeatureKey): boolean {
  if (feature === 'bullseye.simulator') {
    return role === 'platform_admin' || role === 'platform_user'
  }
  if (role === 'platform_admin' || role === 'platform_user') {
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
    return role === 'practice_manager' || role === 'practice_provider' || role === 'practice_pcc'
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
