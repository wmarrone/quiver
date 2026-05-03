import type { FeatureAccessDefaultsPayload } from '@quiver/types'
import {
  APP_KEYS,
  FEATURE_KEYS,
  ORG_TYPES,
  type AppKey,
  type FeatureKey,
  buildAppDefaultRows,
  buildFeatureDefaultRows,
  roleKeysForOrgType,
} from '@quiver/types'
import type { RoleKey } from '@quiver/types'

export type AccessTriState = 'enabled' | 'disabled' | 'inherit'

export type DefaultsMatrix = {
  apps: Record<number, Partial<Record<AppKey, Partial<Record<RoleKey, AccessTriState>>>>>
  features: Record<number, Partial<Record<FeatureKey, Partial<Record<RoleKey, AccessTriState>>>>>
}

function ensureOrg<M extends Record<number, unknown>>(m: M, orgType: number): void {
  if (m[orgType] == null) {
     
    ;(m as Record<number, unknown>)[orgType] = {}
  }
}

export function defaultsPayloadToMatrix(payload: FeatureAccessDefaultsPayload): DefaultsMatrix {
  const matrix: DefaultsMatrix = { apps: {}, features: {} }
  for (const r of payload.appDefaults) {
    const appKey = r.appKey as AppKey
    ensureOrg(matrix.apps, r.orgType)
    const ot = matrix.apps[r.orgType]!
    if (ot[appKey] == null) {
      ot[appKey] = {}
    }
    ot[appKey]![r.roleKey as RoleKey] = r.enabled ? 'enabled' : 'disabled'
  }
  for (const r of payload.featureDefaults) {
    const featureKey = r.featureKey as FeatureKey
    ensureOrg(matrix.features, r.orgType)
    const ot = matrix.features[r.orgType]!
    if (ot[featureKey] == null) {
      ot[featureKey] = {}
    }
    ot[featureKey]![r.roleKey as RoleKey] = r.enabled ? 'enabled' : 'disabled'
  }
  return matrix
}

export function matrixToDefaultsPayload(matrix: DefaultsMatrix): FeatureAccessDefaultsPayload {
  const appDefaults: Array<{
    orgType: number
    roleKey: string
    appKey: string
    enabled: boolean
  }> = []
  const featureDefaults: Array<{
    orgType: number
    roleKey: string
    featureKey: string
    enabled: boolean
  }> = []
  for (const ot of ORG_TYPES) {
    const roles = roleKeysForOrgType(ot.code)
    for (const role of roles) {
      for (const app of APP_KEYS) {
        const s = matrix.apps[ot.code]?.[app]?.[role] ?? 'inherit'
        if (s === 'enabled') {
          appDefaults.push({ orgType: ot.code, roleKey: role, appKey: app, enabled: true })
        } else if (s === 'disabled') {
          appDefaults.push({ orgType: ot.code, roleKey: role, appKey: app, enabled: false })
        }
      }
      for (const feature of FEATURE_KEYS) {
        const s = matrix.features[ot.code]?.[feature]?.[role] ?? 'inherit'
        if (s === 'enabled') {
          featureDefaults.push({
            orgType: ot.code,
            roleKey: role,
            featureKey: feature,
            enabled: true,
          })
        } else if (s === 'disabled') {
          featureDefaults.push({
            orgType: ot.code,
            roleKey: role,
            featureKey: feature,
            enabled: false,
          })
        }
      }
    }
  }
  return { appDefaults, featureDefaults }
}

export function seedDefaultsMatrixPayload(): FeatureAccessDefaultsPayload {
  return {
    appDefaults: [...buildAppDefaultRows()],
    featureDefaults: [...buildFeatureDefaultRows()],
  }
}
