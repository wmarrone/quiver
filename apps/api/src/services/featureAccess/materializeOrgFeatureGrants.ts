import {
  FEATURE_KEYS,
  accessFamilyForFeature,
  buildPlatformAdminGrantRows,
  roleKeysForOrg,
  type AccessFamilies,
  type FeatureKey,
  type RoleKey,
} from '@quiver/types'
import type { EntityManager } from 'typeorm'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'

export type GrantCell = {
  roleKey: string
  featureKey: string
  enabled: boolean
}

function templateKey(orgType: number, roleKey: string, featureKey: string): string {
  return `${orgType}\0${roleKey}\0${featureKey}`
}

/** Enabled cells from `feature_default`. Absence means false. */
export async function loadFeatureDefaultEnabledSet(em: EntityManager): Promise<Set<string>> {
  const rows = await em.getRepository(FeatureDefault).find({ where: { enabled: true } })
  return new Set(rows.map((r) => templateKey(r.orgType, r.roleKey, r.featureKey)))
}

export function grantsFromStoredTemplate(
  orgType: number,
  isPracticeGroup: boolean,
  enabledSet: Set<string>,
  families: AccessFamilies | null,
): GrantCell[] {
  const out: GrantCell[] = []
  for (const role of roleKeysForOrg(orgType, isPracticeGroup)) {
    for (const feature of FEATURE_KEYS) {
      const stored = enabledSet.has(templateKey(orgType, role, feature))
      let enabled = stored
      if (feature !== 'bullseye.simulator' && families != null) {
        const family =
          feature === 'org-admin.locations.manage' ? 'operational' : accessFamilyForFeature(feature)
        if (family !== 'admin' && !families[family]) {
          enabled = false
        }
      }
      out.push({ roleKey: role, featureKey: feature, enabled })
    }
  }
  return out
}

/**
 * Replace every grant row for an org with an explicit per-role checklist.
 * Uses the stored `feature_default` table as the template (absence = false),
 * then applies an optional wizard family overlay.
 */
export async function replaceOrgFeatureGrants(
  em: EntityManager,
  orgId: number,
  orgType: number,
  isPracticeGroup: boolean,
  families: AccessFamilies | null = null,
  opts?: { platformAdminAllFeatures?: boolean },
): Promise<number> {
  const enabledSet = await loadFeatureDefaultEnabledSet(em)
  let rows = grantsFromStoredTemplate(orgType, isPracticeGroup, enabledSet, families)
  if (opts?.platformAdminAllFeatures) {
    const adminKeys = new Set(buildPlatformAdminGrantRows().map((r) => r.featureKey))
    rows = rows.map((r) =>
      r.roleKey === 'platform_admin' && adminKeys.has(r.featureKey as FeatureKey)
        ? { ...r, enabled: true }
        : r,
    )
  }
  await em.delete(OrgFeatureGrant, { orgId })
  if (rows.length === 0) {
    return 0
  }
  await em.getRepository(OrgFeatureGrant).insert(
    rows.map((r) => ({
      orgId,
      roleKey: r.roleKey,
      featureKey: r.featureKey,
      enabled: r.enabled,
    })),
  )
  return rows.length
}

export async function replaceOrgFeatureGrantsFromCells(
  em: EntityManager,
  orgId: number,
  cells: readonly GrantCell[],
): Promise<void> {
  await em.delete(OrgFeatureGrant, { orgId })
  if (cells.length === 0) {
    return
  }
  await em.getRepository(OrgFeatureGrant).insert(
    cells.map((r) => ({
      orgId,
      roleKey: r.roleKey,
      featureKey: r.featureKey,
      enabled: r.enabled,
    })),
  )
}

export function completeGrantChecklist(
  orgType: number,
  isPracticeGroup: boolean,
  cells: readonly GrantCell[],
): GrantCell[] {
  const byCell = new Map(cells.map((c) => [`${c.roleKey}\0${c.featureKey}`, c.enabled]))
  const out: GrantCell[] = []
  for (const role of roleKeysForOrg(orgType, isPracticeGroup)) {
    for (const feature of FEATURE_KEYS) {
      out.push({
        roleKey: role,
        featureKey: feature,
        enabled: byCell.get(`${role}\0${feature}`) ?? false,
      })
    }
  }
  return out
}

export { FEATURE_KEYS }
export type { FeatureKey, RoleKey }
