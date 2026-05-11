import type { OrgFeatureAccessOverridesPayload } from '@quiver/types'
import { FEATURE_KEYS, ROLE_KEYS, type FeatureKey } from '@quiver/types'

import type { AccessTriState } from './buildDefaultsState'

/** Override role column: canonical roles plus org-wide `*`. */
export const OVERRIDE_ROLE_COLUMNS = [...ROLE_KEYS, '*'] as const
export type OverrideRoleColumn = (typeof OVERRIDE_ROLE_COLUMNS)[number]

export type OverridesMatrix = {
  features: Partial<Record<FeatureKey, Partial<Record<OverrideRoleColumn, AccessTriState>>>>
}

export function overridesPayloadToMatrix(
  payload: OrgFeatureAccessOverridesPayload,
): OverridesMatrix {
  const matrix: OverridesMatrix = { features: {} }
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
): OrgFeatureAccessOverridesPayload {
  const featureOverrides: Array<{ roleKey: string; featureKey: string; enabled: boolean }> = []
  for (const feature of FEATURE_KEYS) {
    for (const role of OVERRIDE_ROLE_COLUMNS) {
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
  return { featureOverrides }
}

export function emptyOverridesMatrix(): OverridesMatrix {
  return { features: {} }
}
