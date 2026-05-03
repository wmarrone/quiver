import {
  APP_KEYS,
  FEATURE_KEYS,
  type AppKey,
  type FeatureKey,
  appKeyForFeature,
} from './featureCatalog.js'
import { ORG_TYPES } from './orgTypes.js'
import type { RoleKey } from './userRoles.js'

/** Role keys that can appear for a given organization type code. */
export function roleKeysForOrgType(orgType: number): readonly RoleKey[] {
  if (orgType === 0) {
    return ['platform_admin', 'platform_user']
  }
  if (orgType === 2 || orgType === 3) {
    return ['practice_manager', 'practice_provider', 'practice_pcc']
  }
  return ['org_admin', 'org_user']
}

function defaultAppEnabled(role: RoleKey, app: AppKey): boolean {
  if (app === 'platform-admin') {
    return role === 'platform_admin'
  }
  if (app === 'acquisitions') {
    return true
  }
  // org-admin
  return role === 'org_admin' || role === 'practice_manager' || role === 'platform_admin'
}

function defaultFeatureEnabled(role: RoleKey, feature: FeatureKey): boolean {
  const app = appKeyForFeature(feature)
  if (!defaultAppEnabled(role, app)) {
    return false
  }
  if (feature.startsWith('acquisitions.')) {
    return true
  }
  if (feature === 'org-admin.users.manage') {
    return role === 'org_admin' || role === 'practice_manager' || role === 'platform_admin'
  }
  if (feature === 'org-admin.locations.manage') {
    return role === 'practice_manager' || role === 'platform_admin'
  }
  if (feature.startsWith('platform-admin.')) {
    return role === 'platform_admin'
  }
  return false
}

export type AppDefaultRow = {
  orgType: number
  roleKey: RoleKey
  appKey: AppKey
  enabled: boolean
}

export type FeatureDefaultRow = {
  orgType: number
  roleKey: RoleKey
  featureKey: FeatureKey
  enabled: boolean
}

/** Rows with `enabled: true` only (absence in DB means disabled). */
export function buildAppDefaultRows(): readonly AppDefaultRow[] {
  const out: AppDefaultRow[] = []
  for (const ot of ORG_TYPES) {
    for (const role of roleKeysForOrgType(ot.code)) {
      for (const app of APP_KEYS) {
        if (defaultAppEnabled(role, app)) {
          out.push({ orgType: ot.code, roleKey: role, appKey: app, enabled: true })
        }
      }
    }
  }
  return out
}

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
