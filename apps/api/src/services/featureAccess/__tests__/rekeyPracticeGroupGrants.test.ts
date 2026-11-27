import { describe, expect, it } from 'vitest'
import { FEATURE_KEYS } from '@quiver/types'
import {
  checkRolloutGrantDifference,
  classifyPracticeGroupRoleTransition,
  computePracticeGroupOffGrants,
  computePracticeGroupOnGrants,
} from '../rekeyPracticeGroupGrants'
import type { GrantCell } from '../materializeOrgFeatureGrants'

function makeNetworkCells(
  adminEnabled: readonly string[],
  userEnabled: readonly string[],
): GrantCell[] {
  const adminSet = new Set(adminEnabled)
  const userSet = new Set(userEnabled)
  const cells: GrantCell[] = []
  for (const featureKey of FEATURE_KEYS) {
    cells.push({ roleKey: 'org_admin', featureKey, enabled: adminSet.has(featureKey) })
    cells.push({ roleKey: 'org_user', featureKey, enabled: userSet.has(featureKey) })
  }
  return cells
}

function makePracticeGroupCells(
  managerEnabled: readonly string[],
  providerEnabled: readonly string[],
  pccEnabled: readonly string[],
): GrantCell[] {
  const m = new Set(managerEnabled)
  const p = new Set(providerEnabled)
  const c = new Set(pccEnabled)
  const cells: GrantCell[] = []
  for (const featureKey of FEATURE_KEYS) {
    cells.push({ roleKey: 'practice_manager', featureKey, enabled: m.has(featureKey) })
    cells.push({ roleKey: 'practice_provider', featureKey, enabled: p.has(featureKey) })
    cells.push({ roleKey: 'practice_pcc', featureKey, enabled: c.has(featureKey) })
  }
  return cells
}

describe('classifyPracticeGroupRoleTransition (R4, RD261P2-1)', () => {
  it('returns enter only when entering a practice group from a non-practice-role org', () => {
    expect(classifyPracticeGroupRoleTransition(1, false, 1, true)).toBe('enter')
    expect(classifyPracticeGroupRoleTransition(6, false, 1, true)).toBe('enter')
    expect(classifyPracticeGroupRoleTransition(7, false, 1, true)).toBe('enter')
  })

  it('returns leave only when a practice group leaves the practice-role family', () => {
    expect(classifyPracticeGroupRoleTransition(1, true, 1, false)).toBe('leave')
    expect(classifyPracticeGroupRoleTransition(1, true, 6, false)).toBe('leave')
    expect(classifyPracticeGroupRoleTransition(1, true, 7, false)).toBe('leave')
  })

  it('returns none for practice group <-> plain practice and for all plain-practice type changes', () => {
    // Practice group -> plain practice stays in practice-role family
    expect(classifyPracticeGroupRoleTransition(1, true, 2, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(1, true, 3, false)).toBe('none')
    // Plain practice -> practice group stays in practice-role family
    expect(classifyPracticeGroupRoleTransition(2, false, 1, true)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(3, false, 1, true)).toBe('none')
    // Plain practice -> non-practice org (never re-keyed, RD261P2-1)
    expect(classifyPracticeGroupRoleTransition(2, false, 6, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(2, false, 7, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(2, false, 1, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(3, false, 6, false)).toBe('none')
    // Non-practice org -> plain practice (never re-keyed, RD261P2-1)
    expect(classifyPracticeGroupRoleTransition(6, false, 2, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(7, false, 3, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(1, false, 2, false)).toBe('none')
    // Unchanged / same-family / platform
    expect(classifyPracticeGroupRoleTransition(1, true, 1, true)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(1, false, 1, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(2, false, 3, false)).toBe('none')
    expect(classifyPracticeGroupRoleTransition(0, false, 0, false)).toBe('none')
  })
})

describe('computePracticeGroupOnGrants', () => {
  it('maps org_admin -> practice_manager and org_user -> practice_provider & practice_pcc minus IWMS', () => {
    const before: GrantCell[] = [
      ...makeNetworkCells(
        [
          'org-admin.users.manage',
          'operational.facilities.manage',
          'operational.equipment.manage',
          'vcp.calculator',
        ],
        [
          'vcp.calculator',
          'operational.facilities.manage',
          'operational.equipment.manage',
          'financial.dashboard.portfolio',
        ],
      ),
      { roleKey: 'org_user', featureKey: 'future.custom.key', enabled: true },
    ]
    const after = computePracticeGroupOnGrants(before)
    const at = (roleKey: string, featureKey: string) =>
      after.find((c) => c.roleKey === roleKey && c.featureKey === featureKey)?.enabled

    expect(at('practice_manager', 'org-admin.users.manage')).toBe(true)
    expect(at('practice_manager', 'operational.facilities.manage')).toBe(true)
    expect(at('practice_manager', 'operational.equipment.manage')).toBe(true)
    expect(at('practice_manager', 'vcp.calculator')).toBe(true)
    expect(at('practice_manager', 'financial.dashboard.portfolio')).toBe(false)

    for (const nonAdminRole of ['practice_provider', 'practice_pcc'] as const) {
      expect(at(nonAdminRole, 'vcp.calculator')).toBe(true)
      expect(at(nonAdminRole, 'financial.dashboard.portfolio')).toBe(true)
      expect(at(nonAdminRole, 'future.custom.key')).toBe(true)
      expect(at(nonAdminRole, 'operational.facilities.manage')).toBe(false)
      expect(at(nonAdminRole, 'operational.equipment.manage')).toBe(false)
      expect(at(nonAdminRole, 'org-admin.users.manage')).toBe(false)
    }

    expect(after.some((c) => c.roleKey === 'org_admin' || c.roleKey === 'org_user')).toBe(false)
  })
})

describe('computePracticeGroupOffGrants', () => {
  it('maps practice_manager -> org_admin and intersects practice_provider && practice_pcc for org_user (fail-closed)', () => {
    const before = makePracticeGroupCells(
      ['org-admin.users.manage', 'operational.facilities.manage'],
      ['vcp.calculator', 'operational.facilities.manage', 'vcp.planner'],
      ['vcp.calculator', 'financial.dashboard.portfolio'],
    )
    const after = computePracticeGroupOffGrants(before)
    const at = (roleKey: string, featureKey: string) =>
      after.find((c) => c.roleKey === roleKey && c.featureKey === featureKey)?.enabled

    expect(at('org_admin', 'org-admin.users.manage')).toBe(true)
    expect(at('org_admin', 'operational.facilities.manage')).toBe(true)
    expect(at('org_admin', 'vcp.calculator')).toBe(false)

    // Both Provider and PCC had vcp.calculator -> ON
    expect(at('org_user', 'vcp.calculator')).toBe(true)
    // Provider-only features stay OFF (fail-closed)
    expect(at('org_user', 'operational.facilities.manage')).toBe(false)
    expect(at('org_user', 'vcp.planner')).toBe(false)
    // PCC-only features stay OFF (fail-closed)
    expect(at('org_user', 'financial.dashboard.portfolio')).toBe(false)

    expect(after.every((c) => c.roleKey === 'org_admin' || c.roleKey === 'org_user')).toBe(true)
  })

  it('defaults missing cells to false', () => {
    const after = computePracticeGroupOffGrants([])
    expect(after.every((c) => c.enabled === false)).toBe(true)
  })
})

describe('checkRolloutGrantDifference', () => {
  it('passes when only IWMS is removed from non-admins and counts affected non-admin memberships', () => {
    const before = makeNetworkCells(
      ['org-admin.users.manage', 'operational.facilities.manage', 'vcp.calculator'],
      ['vcp.calculator', 'operational.facilities.manage', 'operational.equipment.manage'],
    )
    const after = computePracticeGroupOnGrants(before)

    const res = checkRolloutGrantDifference(before, after, [
      { userId: 1, isAdmin: true, isProvider: false },
      { userId: 2, isAdmin: false, isProvider: false },
      { userId: 3, isAdmin: false, isProvider: false },
    ])
    expect(res.ok).toBe(true)
    expect(res.violations).toEqual([])
    expect(res.membershipsLostIwms).toBe(2)
  })

  it('reports violations when any membership gains a feature or loses a non-IWMS feature or admin loses IWMS', () => {
    const before = makeNetworkCells(
      ['org-admin.users.manage', 'operational.facilities.manage'],
      ['vcp.calculator', 'vcp.planner'],
    )
    const badAfter = makePracticeGroupCells(
      ['org-admin.users.manage'], // admin lost operational.facilities.manage (forbidden!)
      ['vcp.calculator', 'bullseye.viewer'], // non-admin lost vcp.planner AND gained bullseye.viewer
      ['vcp.calculator'],
    )

    const res = checkRolloutGrantDifference(before, badAfter, [
      { userId: 10, isAdmin: true, isProvider: false },
      { userId: 20, isAdmin: false, isProvider: false },
    ])
    expect(res.ok).toBe(false)
    expect(res.violations).toEqual([
      {
        userId: 10,
        isAdmin: true,
        gained: [],
        lostNonIwms: ['operational.facilities.manage'],
      },
      {
        userId: 20,
        isAdmin: false,
        gained: ['bullseye.viewer'],
        lostNonIwms: ['vcp.planner'],
      },
    ])
    expect(res.membershipsLostIwms).toBe(0)
  })
})
