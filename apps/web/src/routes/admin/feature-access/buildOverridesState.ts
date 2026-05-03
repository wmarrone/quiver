import type { OrgFeatureAccessOverridesPayload } from '@quiver/types'
import {
  APP_KEYS,
  FEATURE_KEYS,
  ROLE_KEYS,
  PLATFORM_ADMIN_APP_KEY,
  PLATFORM_ADMIN_ROLE_KEY,
  isPlatformAdminFeatureKey,
  isPlatformOrgTypeCode,
  type AppKey,
  type FeatureKey,
} from '@quiver/types'

import type { AccessTriState } from './buildDefaultsState'

/** Override role column: canonical roles plus org-wide `*`. */
export const OVERRIDE_ROLE_COLUMNS = [...ROLE_KEYS, '*'] as const
export type OverrideRoleColumn = (typeof OVERRIDE_ROLE_COLUMNS)[number]

export type OverridesMatrix = {
  apps: Partial<Record<AppKey, Partial<Record<OverrideRoleColumn, AccessTriState>>>>
  features: Partial<Record<FeatureKey, Partial<Record<OverrideRoleColumn, AccessTriState>>>>
}

export function overridesPayloadToMatrix(
  payload: OrgFeatureAccessOverridesPayload,
): OverridesMatrix {
  const matrix: OverridesMatrix = { apps: {}, features: {} }
  for (const r of payload.appOverrides) {
    const appKey = r.appKey as AppKey
    const col = r.roleKey as OverrideRoleColumn
    if (matrix.apps[appKey] == null) {
      matrix.apps[appKey] = {}
    }
    matrix.apps[appKey]![col] = r.enabled ? 'enabled' : 'disabled'
  }
  for (const r of payload.featureOverrides) {
    const featureKey = r.featureKey as FeatureKey
    const col = r.roleKey as OverrideRoleColumn
    if (matrix.features[featureKey] == null) {
      matrix.features[featureKey] = {}
    }
    matrix.features[featureKey]![col] = r.enabled ? 'enabled' : 'disabled'
  }
  return matrix
}

export function matrixToOverridesPayload(
  matrix: OverridesMatrix,
  homeOrgTypeCode: number,
): OrgFeatureAccessOverridesPayload {
  const appOverrides: Array<{ roleKey: string; appKey: string; enabled: boolean }> = []
  const featureOverrides: Array<{ roleKey: string; featureKey: string; enabled: boolean }> = []
  for (const app of APP_KEYS) {
    if (app === PLATFORM_ADMIN_APP_KEY && !isPlatformOrgTypeCode(homeOrgTypeCode)) {
      continue
    }
    for (const role of OVERRIDE_ROLE_COLUMNS) {
      if (
        app === PLATFORM_ADMIN_APP_KEY &&
        isPlatformOrgTypeCode(homeOrgTypeCode) &&
        role === PLATFORM_ADMIN_ROLE_KEY
      ) {
        appOverrides.push({
          roleKey: PLATFORM_ADMIN_ROLE_KEY,
          appKey: app,
          enabled: true,
        })
        continue
      }
      const s = matrix.apps[app]?.[role] ?? 'inherit'
      if (s === 'enabled') {
        appOverrides.push({ roleKey: role === '*' ? '*' : role, appKey: app, enabled: true })
      }
    }
  }
  for (const feature of FEATURE_KEYS) {
    if (isPlatformAdminFeatureKey(feature) && !isPlatformOrgTypeCode(homeOrgTypeCode)) {
      continue
    }
    for (const role of OVERRIDE_ROLE_COLUMNS) {
      if (isPlatformAdminFeatureKey(feature) && isPlatformOrgTypeCode(homeOrgTypeCode)) {
        const appOn =
          role === PLATFORM_ADMIN_ROLE_KEY
            ? true
            : matrix.apps[PLATFORM_ADMIN_APP_KEY]?.[role] === 'enabled'
        if (appOn) {
          featureOverrides.push({
            roleKey: role === '*' ? '*' : role,
            featureKey: feature,
            enabled: true,
          })
        }
        continue
      }
      const s = matrix.features[feature]?.[role] ?? 'inherit'
      if (s === 'enabled') {
        featureOverrides.push({
          roleKey: role === '*' ? '*' : role,
          featureKey: feature,
          enabled: true,
        })
      }
    }
  }
  return { appOverrides, featureOverrides }
}

export function emptyOverridesMatrix(): OverridesMatrix {
  return { apps: {}, features: {} }
}
