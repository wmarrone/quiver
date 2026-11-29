import type { FeatureAccessDefaultsPayload } from './api/featureAccess.js'
import { FEATURE_DEFAULT_ORG_GROUPS, roleKeysForOrg } from './featureAccessDefaults.js'
import { FEATURE_KEYS, type FeatureKey } from './featureCatalog.js'
import type { RoleKey } from './userRoles.js'

export type AccessTriState = 'enabled' | 'disabled' | 'inherit'

export type DefaultsMatrix = {
  features: Record<number, Partial<Record<FeatureKey, Partial<Record<RoleKey, AccessTriState>>>>>
}

function ensureOrg<M extends Record<number, unknown>>(m: M, orgType: number): void {
  if (m[orgType] == null) {
    ;(m as Record<number, unknown>)[orgType] = {}
  }
}

/**
 * Hydrate the full defaults matrix from the flat `featureDefaults` array returned by
 * `GET /api/internal/feature-access/defaults`. Preserves both regular Network and
 * practice-group role sets (QVR-261) as well as Platform rows.
 */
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

/**
 * Serialize a `DefaultsMatrix` back to the full `PUT /api/internal/feature-access/defaults`
 * payload covering every `(orgType, roleKey, featureKey)` cell across all
 * `FEATURE_DEFAULT_ORG_GROUPS` (including both Network and practice-group role sets).
 */
export function matrixToDefaultsPayload(matrix: DefaultsMatrix): FeatureAccessDefaultsPayload {
  const featureDefaults: Array<{
    orgType: number
    roleKey: string
    featureKey: string
    enabled: boolean
  }> = []
  for (const group of FEATURE_DEFAULT_ORG_GROUPS) {
    const roles = roleKeysForOrg(group.orgType, group.isPracticeGroup)
    for (const role of roles) {
      for (const feature of FEATURE_KEYS) {
        const s = matrix.features[group.orgType]?.[feature]?.[role] ?? 'disabled'
        featureDefaults.push({
          orgType: group.orgType,
          roleKey: role,
          featureKey: feature,
          enabled: s === 'enabled',
        })
      }
    }
  }
  return { featureDefaults }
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

export type FeatureDefaultCellPatch = {
  orgType: number
  roleKey: string
  featureKey: string
  enabled: boolean
}

/**
 * Apply targeted cell updates onto an existing full defaults payload without dropping
 * untouched Network, practice-group, or Platform default rows (AC18).
 */
export function applyFeatureDefaultPatches(
  existing: FeatureAccessDefaultsPayload,
  updates: readonly FeatureDefaultCellPatch[],
): FeatureAccessDefaultsPayload {
  const matrix = defaultsPayloadToMatrix(existing)
  for (const u of updates) {
    ensureOrg(matrix.features, u.orgType)
    const ot = matrix.features[u.orgType]!
    const fk = u.featureKey as FeatureKey
    if (ot[fk] == null) {
      ot[fk] = {}
    }
    ot[fk]![u.roleKey as RoleKey] = u.enabled ? 'enabled' : 'disabled'
  }
  return matrixToDefaultsPayload(matrix)
}
