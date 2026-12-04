import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS, personAssignmentMode, type FeatureKey } from '@quiver/types'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import {
  buildFrozenGrantRows,
  FREEZE_FEATURE_KEYS,
  mergeOverride,
} from '../../../migrations/1745645100070-OrgFeatureGrantFreeze'
import { testPrincipal } from '../../testPrincipal'
import { makeGrantDataSource, type AssignmentRow } from './grantDataSource'

function rolesForOrgType(orgType: number): readonly string[] {
  if (orgType === 0) {
    return ['platform_admin', 'platform_user']
  }
  if (orgType === 2 || orgType === 3) {
    return ['practice_manager', 'practice_provider', 'practice_pcc']
  }
  return ['org_admin', 'org_user']
}

/** Local pre-freeze rule: override (incl. `*`) then type default. Not imported from the migration. */
function preFreezeEnabled(
  role: string,
  overrideRows: readonly { role_key: string; enabled: number }[],
  defaultOn: ReadonlySet<string>,
  orgType: number,
  feature: string,
): boolean {
  const specific = overrideRows.filter((r) => r.role_key !== '*' && r.role_key === role)
  if (specific.some((r) => r.enabled === 1)) return true
  if (specific.some((r) => r.enabled === 0)) return false
  const wild = overrideRows.find((r) => r.role_key === '*')
  if (wild != null) return wild.enabled === 1
  return defaultOn.has(`${orgType}\0${role}\0${feature}`)
}

function cellKey(orgId: number, role: string, feature: string): string {
  return `${orgId}|${role}|${feature}`
}

describe('freeze backfill resolve', () => {
  it('expands * per role and prefers role-specific enabled', () => {
    expect(mergeOverride('org_admin', [{ role_key: '*', enabled: 0 }])).toBe(false)
    expect(
      mergeOverride('org_admin', [
        { role_key: '*', enabled: 0 },
        { role_key: 'org_admin', enabled: 1 },
      ]),
    ).toBe(true)
    expect(
      mergeOverride('org_user', [
        { role_key: '*', enabled: 1 },
        { role_key: 'org_admin', enabled: 0 },
      ]),
    ).toBe(true)
  })

  it('before/after resolved access is identical except platform_admin all-on', async () => {
    const orgs = [
      { id: 10, type: 0 },
      { id: 20, type: 1 },
      { id: 30, type: 2 },
    ]
    const overrideRows = [
      { org_id: 20, role_key: '*', feature_key: 'cdr.clinical-review.read', enabled: 0 },
      {
        org_id: 20,
        role_key: 'org_admin',
        feature_key: 'cdr.clinical-review.read',
        enabled: 1,
      },
      { org_id: 30, role_key: 'practice_manager', feature_key: 'bullseye.viewer', enabled: 1 },
      { org_id: 10, role_key: 'platform_admin', feature_key: 'vcp.calculator', enabled: 0 },
    ]
    const defaultRows = [
      { org_type: 1, role_key: 'org_admin', feature_key: 'vcp.calculator', enabled: 1 },
    ]

    const defaultOn = new Set(
      defaultRows.map((r) => `${r.org_type}\0${r.role_key}\0${r.feature_key}`),
    )
    const overridesByOrgFeature = new Map<string, { role_key: string; enabled: number }[]>()
    for (const row of overrideRows) {
      const k = `${row.org_id}\0${row.feature_key}`
      const list = overridesByOrgFeature.get(k) ?? []
      list.push({ role_key: row.role_key, enabled: row.enabled })
      overridesByOrgFeature.set(k, list)
    }

    const before = new Set<string>()
    for (const org of orgs) {
      for (const role of rolesForOrgType(org.type)) {
        for (const feature of FREEZE_FEATURE_KEYS) {
          const ovr = overridesByOrgFeature.get(`${org.id}\0${feature}`) ?? []
          if (preFreezeEnabled(role, ovr, defaultOn, org.type, feature)) {
            before.add(cellKey(org.id, role, feature))
          }
        }
      }
    }

    const frozen = buildFrozenGrantRows(orgs, overrideRows, defaultRows)
    const seen = new Set<string>()
    const assignments: AssignmentRow[] = []
    for (const row of frozen) {
      if (!row.enabled) continue
      const org = orgs.find((candidate) => candidate.id === row.orgId)
      if (org == null) continue
      const mode = personAssignmentMode(row.featureKey as FeatureKey)
      const needsRow = mode === 'all-orgs' || (mode === 'regular-network' && org.type === 1)
      if (!needsRow) continue
      const slot = `${org.id}|${row.featureKey}`
      if (seen.has(slot)) continue
      seen.add(slot)
      assignments.push({
        userId: org.id,
        orgId: org.id,
        featureKey: row.featureKey,
        allPractices: true,
      })
    }
    const ds = makeGrantDataSource(frozen, assignments)
    const after = new Set<string>()
    for (const org of orgs) {
      for (const role of rolesForOrgType(org.type)) {
        const p = testPrincipal({
          userId: org.id,
          orgId: org.id,
          orgType: org.type,
          isAdmin: role.includes('admin') || role === 'practice_manager',
          roleKeys: [role as 'org_admin'],
          homeOrgType: org.type,
          homeIsAdmin: role.includes('admin') || role === 'practice_manager',
        })
        const access = await new FeatureAccessResolver(ds, p).getAccess()
        for (const feature of access.features) {
          after.add(cellKey(org.id, role, feature))
        }
      }
    }

    const onlyAfter = [...after].filter((k) => !before.has(k)).sort()
    const onlyBefore = [...before].filter((k) => !after.has(k)).sort()
    expect(onlyBefore).toEqual([])

    const platformAdminAllOn = FREEZE_FEATURE_KEYS.filter((f) =>
      (FEATURE_KEYS as readonly string[]).includes(f),
    )
      .map((f) => cellKey(10, 'platform_admin', f))
      .sort()
    expect(onlyAfter).toEqual(platformAdminAllOn)
    expect(platformAdminAllOn.length).toBeGreaterThan(0)
    for (const k of platformAdminAllOn) {
      expect(after.has(k)).toBe(true)
    }

    expect(before.has(cellKey(20, 'org_admin', 'cdr.clinical-review.read'))).toBe(true)
    expect(before.has(cellKey(20, 'org_user', 'cdr.clinical-review.read'))).toBe(false)
    expect(before.has(cellKey(20, 'org_admin', 'vcp.calculator'))).toBe(true)
    expect(before.has(cellKey(30, 'practice_manager', 'bullseye.viewer'))).toBe(true)
    expect(before.has(cellKey(10, 'platform_admin', 'vcp.calculator'))).toBe(false)
  })
})
