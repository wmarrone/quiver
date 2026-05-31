import type { OrgFeatureAccessOverridesPayload } from '@quiver/types'
import {
  FEATURE_KEYS,
  FEATURE_SETS,
  ROLE_KEYS,
  roleKeysForOrgType,
  type FeatureKey,
  type FeatureSetKey,
} from '@quiver/types'

import type { AccessTriState } from './buildDefaultsState'
import { shouldShowFeatureAccessSwitch } from './platformFeatureAccessUi'

/** Override role column: canonical roles plus org-wide `*`. */
export const OVERRIDE_ROLE_COLUMNS = [...ROLE_KEYS, '*'] as const
export type OverrideRoleColumn = (typeof OVERRIDE_ROLE_COLUMNS)[number]

export type OverridesMatrix = {
  features: Partial<Record<FeatureKey, Partial<Record<OverrideRoleColumn, AccessTriState>>>>
}

export function overrideRoleColumnsForOrgType(orgType: number): readonly OverrideRoleColumn[] {
  return [...roleKeysForOrgType(orgType), '*']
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
  columns: readonly OverrideRoleColumn[],
): OrgFeatureAccessOverridesPayload {
  const featureOverrides: Array<{ roleKey: string; featureKey: string; enabled: boolean }> = []
  for (const feature of FEATURE_KEYS) {
    for (const role of columns) {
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

export function clearFeatureSetInOverridesMatrix(
  matrix: OverridesMatrix,
  setKey: FeatureSetKey,
  columns: readonly OverrideRoleColumn[],
  orgType: number,
): OverridesMatrix {
  const def = FEATURE_SETS.find((s) => s.key === setKey)
  if (def == null) {
    return matrix
  }
  let m = matrix
  for (const fk of def.features) {
    for (const role of columns) {
      if (!shouldShowFeatureAccessSwitch(fk, role, { effectiveOrgType: orgType })) {
        continue
      }
      m = setOverrideFeatureCell(m, fk, role, 'inherit')
    }
  }
  return m
}

export function enableFeatureSetInOverridesMatrix(
  matrix: OverridesMatrix,
  setKey: FeatureSetKey,
  columns: readonly OverrideRoleColumn[],
  orgType: number,
): OverridesMatrix {
  const def = FEATURE_SETS.find((s) => s.key === setKey)
  if (def == null) {
    return matrix
  }
  let m = matrix
  for (const fk of def.features) {
    for (const role of columns) {
      if (!shouldShowFeatureAccessSwitch(fk, role, { effectiveOrgType: orgType })) {
        continue
      }
      m = setOverrideFeatureCell(m, fk, role, 'enabled')
    }
  }
  return m
}

function setOverrideFeatureCell(
  matrix: OverridesMatrix,
  featureKey: FeatureKey,
  role: OverrideRoleColumn,
  next: AccessTriState,
): OverridesMatrix {
  const features = { ...matrix.features }
  const row = { ...(features[featureKey] ?? {}) }
  if (next === 'inherit') {
    delete row[role]
  } else {
    row[role] = next
  }
  const nextFeatures = { ...features }
  if (Object.keys(row).length === 0) {
    delete nextFeatures[featureKey]
  } else {
    nextFeatures[featureKey] = row
  }
  return { ...matrix, features: nextFeatures }
}

export function emptyOverridesMatrix(): OverridesMatrix {
  return { features: {} }
}

function serializeOverridesMatrix(
  matrix: OverridesMatrix,
  columns: readonly OverrideRoleColumn[],
): string {
  return JSON.stringify(
    matrixToOverridesPayload(matrix, columns)
      .featureOverrides.map((r) => `${r.roleKey}\0${r.featureKey}\0${r.enabled}`)
      .sort(),
  )
}

export function overridesMatricesEqual(
  a: OverridesMatrix,
  b: OverridesMatrix,
  columns: readonly OverrideRoleColumn[],
): boolean {
  return serializeOverridesMatrix(a, columns) === serializeOverridesMatrix(b, columns)
}

export function cloneOverridesMatrix(matrix: OverridesMatrix): OverridesMatrix {
  return structuredClone(matrix)
}
