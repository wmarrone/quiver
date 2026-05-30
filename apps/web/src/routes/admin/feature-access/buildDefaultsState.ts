import type { FeatureAccessDefaultsPayload } from '@quiver/types'
import {
  FEATURE_KEYS,
  ORG_TYPES,
  buildFeatureDefaultRows,
  roleKeysForOrgType,
  type FeatureKey,
  type RoleKey,
} from '@quiver/types'

export type AccessTriState = 'enabled' | 'disabled' | 'inherit'

export type DefaultsMatrix = {
  features: Record<number, Partial<Record<FeatureKey, Partial<Record<RoleKey, AccessTriState>>>>>
}

function ensureOrg<M extends Record<number, unknown>>(m: M, orgType: number): void {
  if (m[orgType] == null) {
    ;(m as Record<number, unknown>)[orgType] = {}
  }
}

export function defaultsPayloadToMatrix(payload: FeatureAccessDefaultsPayload): DefaultsMatrix {
  const matrix: DefaultsMatrix = { features: {} }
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
  const featureDefaults: Array<{
    orgType: number
    roleKey: string
    featureKey: string
    enabled: boolean
  }> = []
  for (const ot of ORG_TYPES) {
    const roles = roleKeysForOrgType(ot.code)
    for (const role of roles) {
      for (const feature of FEATURE_KEYS) {
        const s = matrix.features[ot.code]?.[feature]?.[role] ?? 'inherit'
        if (s === 'enabled') {
          featureDefaults.push({
            orgType: ot.code,
            roleKey: role,
            featureKey: feature,
            enabled: true,
          })
        }
      }
    }
  }
  return { featureDefaults }
}

export function seedDefaultsMatrixPayload(): FeatureAccessDefaultsPayload {
  return {
    featureDefaults: [...buildFeatureDefaultRows()],
  }
}

function serializeDefaultsMatrix(matrix: DefaultsMatrix): string {
  return JSON.stringify(
    matrixToDefaultsPayload(matrix)
      .featureDefaults.map((r) => `${r.orgType}\0${r.roleKey}\0${r.featureKey}\0${r.enabled}`)
      .sort(),
  )
}

export function defaultsMatricesEqual(a: DefaultsMatrix, b: DefaultsMatrix): boolean {
  return serializeDefaultsMatrix(a) === serializeDefaultsMatrix(b)
}

export function cloneDefaultsMatrix(matrix: DefaultsMatrix): DefaultsMatrix {
  return structuredClone(matrix)
}
