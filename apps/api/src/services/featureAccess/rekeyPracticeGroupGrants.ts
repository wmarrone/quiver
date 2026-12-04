import {
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  isIwmsFeatureKey,
  orgUsesPracticeRoles,
  roleKeysForUser,
  type RoleKey,
} from '@quiver/types'
import { IsNull, type EntityManager } from 'typeorm'
import type { Org } from '../../entities/Org'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { canonicalSha256 } from '../assistant/assistantConfirmToken'
import { diffOrgFeatureOverrides } from '../../util/featureAccessAuditDiff'
import { replaceOrgFeatureGrantsFromCells, type GrantCell } from './materializeOrgFeatureGrants'
import { personAssignmentDecision } from './networkAssignedCatalog'

const NETWORK_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('network')!.code

const PRACTICE_ROLE_KEYS: readonly RoleKey[] = [
  'practice_manager',
  'practice_provider',
  'practice_pcc',
]

export type RolloutMembershipRow = {
  userId: number
  isAdmin: boolean
  isProvider: boolean
}

export type RolloutGrantViolation = {
  userId: number
  isAdmin: boolean
  gained: string[]
  lostNonIwms: string[]
}

export type RolloutDifferenceResult = {
  ok: boolean
  violations: RolloutGrantViolation[]
  membershipsLostIwms: number
}

export type PracticeGroupRoleTransition = 'enter' | 'leave' | 'none'

export type PracticeGroupEnableRekeyResult = {
  featureChanges: ReturnType<typeof diffOrgFeatureOverrides>
  grantCellsRekeyed: number
  providerFlagsSet: number
}

export type PracticeGroupDisableRekeyResult = {
  featureChanges: ReturnType<typeof diffOrgFeatureOverrides>
  grantCellsRekeyed: number
  providerFlagsCleared: number
}

/**
 * Single canonical R4 re-key trigger (practice groups only; plain practices are never re-keyed).
 * - Entering runs only when the org did not use practice roles before, does after, and ends up
 *   as a practice group (`nextIsPracticeGroup === true`).
 * - Leaving runs only when a practice group (`previousIsPracticeGroup === true`) leaves the
 *   practice-role family (`!orgUsesPracticeRoles(effectiveType, nextIsPracticeGroup)`).
 */
export function classifyPracticeGroupRoleTransition(
  previousType: number,
  previousIsPracticeGroup: boolean,
  effectiveType: number,
  nextIsPracticeGroup: boolean,
): PracticeGroupRoleTransition {
  const previousUsesPracticeRoles = orgUsesPracticeRoles(previousType, previousIsPracticeGroup)
  const nextUsesPracticeRoles = orgUsesPracticeRoles(effectiveType, nextIsPracticeGroup)
  if (!previousUsesPracticeRoles && nextUsesPracticeRoles && nextIsPracticeGroup) {
    return 'enter'
  }
  if (previousUsesPracticeRoles && previousIsPracticeGroup && !nextUsesPracticeRoles) {
    return 'leave'
  }
  return 'none'
}

function collectFeatureKeys(
  beforeCells: readonly GrantCell[],
  sourceRoles: ReadonlySet<string>,
): string[] {
  const seen = new Set<string>(FEATURE_KEYS)
  const extras: string[] = []
  for (const cell of beforeCells) {
    if (sourceRoles.has(cell.roleKey) && !seen.has(cell.featureKey)) {
      seen.add(cell.featureKey)
      extras.push(cell.featureKey)
    }
  }
  extras.sort()
  return [...FEATURE_KEYS, ...extras]
}

function cellEnabledMap(cells: readonly GrantCell[]): Map<string, boolean> {
  return new Map(cells.map((c) => [`${c.roleKey}\0${c.featureKey}`, c.enabled]))
}

/**
 * Map Network `org_admin` / `org_user` grant cells onto practice-group roles:
 * `practice_manager` <- `org_admin`, `practice_provider` & `practice_pcc` <- `org_user` minus IWMS.
 */
export function computePracticeGroupOnGrants(beforeCells: readonly GrantCell[]): GrantCell[] {
  const byCell = cellEnabledMap(beforeCells)
  const featureKeys = collectFeatureKeys(beforeCells, new Set(['org_admin', 'org_user']))
  const out: GrantCell[] = []
  for (const roleKey of PRACTICE_ROLE_KEYS) {
    for (const featureKey of featureKeys) {
      const enabled =
        roleKey === 'practice_manager'
          ? (byCell.get(`org_admin\0${featureKey}`) ?? false)
          : isIwmsFeatureKey(featureKey)
            ? false
            : (byCell.get(`org_user\0${featureKey}`) ?? false)
      out.push({ roleKey, featureKey, enabled })
    }
  }
  return out
}

/**
 * Fail-closed mapping when a practice group leaves the practice-role family:
 * `org_admin` <- `practice_manager`, `org_user` <- `practice_provider && practice_pcc`.
 */
export function computePracticeGroupOffGrants(beforeCells: readonly GrantCell[]): GrantCell[] {
  const byCell = cellEnabledMap(beforeCells)
  const featureKeys = collectFeatureKeys(beforeCells, new Set(PRACTICE_ROLE_KEYS))
  const out: GrantCell[] = []
  for (const featureKey of featureKeys) {
    out.push({
      roleKey: 'org_admin',
      featureKey,
      enabled: byCell.get(`practice_manager\0${featureKey}`) ?? false,
    })
  }
  for (const featureKey of featureKeys) {
    out.push({
      roleKey: 'org_user',
      featureKey,
      enabled:
        byCell.get(`practice_provider\0${featureKey}`) === true &&
        byCell.get(`practice_pcc\0${featureKey}`) === true,
    })
  }
  return out
}

function enabledFeatureSet(cells: readonly GrantCell[], roles: readonly RoleKey[]): Set<string> {
  const roleSet = new Set<string>(roles)
  const enabled = new Set<string>()
  for (const cell of cells) {
    if (cell.enabled && roleSet.has(cell.roleKey)) {
      enabled.add(cell.featureKey)
    }
  }
  return enabled
}

/**
 * R3 zero-difference invariant over enabled `org_feature_grant` cells per active membership.
 * Only `IWMS_FEATURE_KEYS` may be removed from non-admins; any feature gained or any non-IWMS
 * feature lost is a violation that rolls back the migration transaction.
 */
export function checkRolloutGrantDifference(
  beforeCells: readonly GrantCell[],
  afterCells: readonly GrantCell[],
  activeMemberships: readonly RolloutMembershipRow[],
): RolloutDifferenceResult {
  const violations: RolloutGrantViolation[] = []
  let membershipsLostIwms = 0

  for (const member of activeMemberships) {
    const beforeRoles = roleKeysForUser(
      NETWORK_ORG_TYPE_CODE,
      false,
      member.isAdmin,
      member.isProvider,
    )
    const afterRoles = roleKeysForUser(
      NETWORK_ORG_TYPE_CODE,
      true,
      member.isAdmin,
      member.isAdmin ? member.isProvider : true,
    )
    const beforeEnabled = enabledFeatureSet(beforeCells, beforeRoles)
    const afterEnabled = enabledFeatureSet(afterCells, afterRoles)

    const gained = [...afterEnabled].filter((f) => !beforeEnabled.has(f))
    const lost = [...beforeEnabled].filter((f) => !afterEnabled.has(f))
    const lostNonIwms = member.isAdmin ? lost : lost.filter((f) => !isIwmsFeatureKey(f))

    if (gained.length > 0 || lostNonIwms.length > 0) {
      violations.push({ userId: member.userId, isAdmin: member.isAdmin, gained, lostNonIwms })
    }
    if (!member.isAdmin && lost.some((f) => isIwmsFeatureKey(f))) {
      membershipsLostIwms += 1
    }
  }

  return { ok: violations.length === 0, violations, membershipsLostIwms }
}

export async function loadOrgGrantCells(em: EntityManager, orgId: number): Promise<GrantCell[]> {
  const rows = await em.getRepository(OrgFeatureGrant).find({
    where: { orgId },
    order: { id: 'ASC' },
  })
  return rows.map((r) => ({ roleKey: r.roleKey, featureKey: r.featureKey, enabled: r.enabled }))
}

export type OrgPracticeGroupOrTypeChangePreview = {
  transition: PracticeGroupRoleTransition
  previousType: number
  nextType: number
  previousIsPracticeGroup: boolean
  nextIsPracticeGroup: boolean
  featureChanges: ReturnType<typeof diffOrgFeatureOverrides>
  providerFlagChanges: Array<{
    userSlug: string
    membershipActive: boolean
    beforeIsProvider: boolean
    afterIsProvider: boolean
  }>
  userMirrorProviderChanges: Array<{
    userSlug: string
    beforeIsProvider: boolean
    afterIsProvider: boolean
  }>
  nonclinicalScopeChanges: Array<{
    userSlug: string
    beforeScope: number
    afterScope: number
  }>
  prunedFeatureAssignments: Array<{
    assignmentSlug: string
    userSlug: string
    featureKey: string
  }>
  stateFingerprint: string
}

/**
 * Shared read-only preview for `org_type_change` and `org_practice_group_flip` (R9, AC10).
 * Uses `classifyPracticeGroupRoleTransition`, `computePracticeGroupOnGrants`, and
 * `computePracticeGroupOffGrants` to compute exact grant diffs, Provider-flag flips
 * (including deactivated memberships), `user.is_provider` mirror flips, and QVR-176
 * assignments affected, plus a canonical state fingerprint over org, grants, memberships,
 * and active assignments.
 */
export async function previewOrgPracticeGroupOrTypeChange(
  em: EntityManager,
  org: Org,
  nextType: number,
  nextIsPracticeGroup: boolean,
): Promise<OrgPracticeGroupOrTypeChangePreview> {
  const transition = classifyPracticeGroupRoleTransition(
    org.type,
    org.isPracticeGroup,
    nextType,
    nextIsPracticeGroup,
  )
  const beforeCells = await loadOrgGrantCells(em, org.id)
  const afterCells =
    transition === 'enter'
      ? computePracticeGroupOnGrants(beforeCells)
      : transition === 'leave'
        ? computePracticeGroupOffGrants(beforeCells)
        : beforeCells
  const featureChanges =
    transition === 'none'
      ? { added: [], changed: [], removed: [] }
      : diffOrgFeatureOverrides(beforeCells, afterCells)

  const memberships = await em.getRepository(UserOrgMembership).find({
    where: { orgId: org.id },
    relations: ['user'],
    order: { userId: 'ASC', orgId: 'ASC' },
  })
  const homeUsers = await em.getRepository(User).find({
    where: { orgId: org.id },
    order: { id: 'ASC' },
  })
  const activeAssignments = await em.getRepository(UserFeatureAssignment).find({
    where: { orgId: org.id, revokedAt: IsNull() },
    relations: ['user'],
    order: { id: 'ASC' },
  })

  const providerFlagChanges: OrgPracticeGroupOrTypeChangePreview['providerFlagChanges'] = []
  const userMirrorProviderChanges: OrgPracticeGroupOrTypeChangePreview['userMirrorProviderChanges'] =
    []
  const nonclinicalScopeChanges: OrgPracticeGroupOrTypeChangePreview['nonclinicalScopeChanges'] = []

  if (transition === 'enter') {
    for (const m of memberships) {
      if (!m.isAdmin && !m.isProvider) {
        providerFlagChanges.push({
          userSlug: m.user?.slug ?? '',
          membershipActive: m.deactivatedAt == null,
          beforeIsProvider: false,
          afterIsProvider: true,
        })
      }
    }
    for (const u of homeUsers) {
      if (!u.isAdmin && !u.isProvider) {
        userMirrorProviderChanges.push({
          userSlug: u.slug,
          beforeIsProvider: false,
          afterIsProvider: true,
        })
      }
    }
  } else if (transition === 'leave') {
    for (const m of memberships) {
      if (m.isProvider) {
        providerFlagChanges.push({
          userSlug: m.user?.slug ?? '',
          membershipActive: m.deactivatedAt == null,
          beforeIsProvider: true,
          afterIsProvider: false,
        })
      }
    }
    for (const u of homeUsers) {
      if (u.isProvider) {
        userMirrorProviderChanges.push({
          userSlug: u.slug,
          beforeIsProvider: true,
          afterIsProvider: false,
        })
      }
    }
  }

  // Nonclinical scope changes when leaving a practice/practice-group org type
  const wasNonclinicalOrg = orgUsesPracticeRoles(org.type, org.isPracticeGroup)
  const nextNonclinicalOrg = orgUsesPracticeRoles(nextType, nextIsPracticeGroup)
  if (wasNonclinicalOrg && !nextNonclinicalOrg) {
    for (const m of memberships) {
      if (m.deactivatedAt == null && m.nonclinicalScope === 2) {
        nonclinicalScopeChanges.push({
          userSlug: m.user?.slug ?? '',
          beforeScope: m.nonclinicalScope,
          afterScope: 1,
        })
      }
    }
  }

  // Rows reconcilePersonAssignmentsForOrgChange will revoke. A practice-group flip
  // keeps financial and VCP rows and drops IWMS. A type change drops a row the new hat cannot keep.
  const hatChanges =
    org.type !== nextType || org.isPracticeGroup !== nextIsPracticeGroup
  const prunedFeatureAssignments: OrgPracticeGroupOrTypeChangePreview['prunedFeatureAssignments'] =
    []
  if (hatChanges) {
    for (const a of activeAssignments) {
      const key = (FEATURE_KEYS as readonly string[]).includes(a.featureKey)
        ? (a.featureKey as (typeof FEATURE_KEYS)[number])
        : null
      const drop =
        key == null ||
        (() => {
          const before = personAssignmentDecision(key, org.type, org.isPracticeGroup)
          const after = personAssignmentDecision(key, nextType, nextIsPracticeGroup)
          return (
            !after.applies ||
            !after.required ||
            (before.scope === 'practice-list' &&
              after.scope === 'whole-organization' &&
              a.allPractices !== true)
          )
        })()
      if (!drop) continue
      prunedFeatureAssignments.push({
        assignmentSlug: a.slug,
        userSlug: a.user?.slug ?? '',
        featureKey: a.featureKey,
      })
    }
  }

  const stateFingerprint = canonicalSha256({
    org: {
      slug: org.slug,
      type: org.type,
      isPracticeGroup: org.isPracticeGroup,
      updatedAt: org.updatedAt.toISOString(),
    },
    grants: beforeCells.map((c) => `${c.roleKey}:${c.featureKey}:${c.enabled ? 1 : 0}`).sort(),
    memberships: memberships.map((m) => ({
      userId: m.userId,
      orgId: m.orgId,
      isAdmin: m.isAdmin,
      isProvider: m.isProvider,
      nonclinicalScope: m.nonclinicalScope,
      deactivatedAt: m.deactivatedAt?.toISOString() ?? null,
    })),
    assignments: activeAssignments.map((a) => ({
      slug: a.slug,
      featureKey: a.featureKey,
      updatedAt: a.updatedAt.toISOString(),
    })),
  })

  return {
    transition,
    previousType: org.type,
    nextType,
    previousIsPracticeGroup: org.isPracticeGroup,
    nextIsPracticeGroup,
    featureChanges,
    providerFlagChanges,
    userMirrorProviderChanges,
    nonclinicalScopeChanges,
    prunedFeatureAssignments,
    stateFingerprint,
  }
}

export async function rekeyOrgOnPracticeGroupEnable(
  em: EntityManager,
  orgId: number,
): Promise<PracticeGroupEnableRekeyResult> {
  const beforeCells = await loadOrgGrantCells(em, orgId)
  const afterCells = computePracticeGroupOnGrants(beforeCells)
  await replaceOrgFeatureGrantsFromCells(em, orgId, afterCells)

  const membershipResult = await em
    .createQueryBuilder()
    .update(UserOrgMembership)
    .set({ isProvider: true })
    .where('org_id = :orgId', { orgId })
    .andWhere('is_admin = 0')
    .andWhere('is_provider = 0')
    .execute()

  await em
    .createQueryBuilder()
    .update(User)
    .set({ isProvider: true })
    .where('org_id = :orgId', { orgId })
    .andWhere('is_admin = 0')
    .andWhere('is_provider = 0')
    .execute()

  return {
    featureChanges: diffOrgFeatureOverrides(beforeCells, afterCells),
    grantCellsRekeyed: afterCells.length,
    providerFlagsSet: membershipResult.affected ?? 0,
  }
}

export async function rekeyOrgOnPracticeGroupDisable(
  em: EntityManager,
  orgId: number,
): Promise<PracticeGroupDisableRekeyResult> {
  const beforeCells = await loadOrgGrantCells(em, orgId)
  const afterCells = computePracticeGroupOffGrants(beforeCells)
  await replaceOrgFeatureGrantsFromCells(em, orgId, afterCells)

  const membershipResult = await em
    .createQueryBuilder()
    .update(UserOrgMembership)
    .set({ isProvider: false })
    .where('org_id = :orgId', { orgId })
    .andWhere('is_provider = 1')
    .execute()

  await em
    .createQueryBuilder()
    .update(User)
    .set({ isProvider: false })
    .where('org_id = :orgId', { orgId })
    .andWhere('is_provider = 1')
    .execute()

  return {
    featureChanges: diffOrgFeatureOverrides(beforeCells, afterCells),
    grantCellsRekeyed: afterCells.length,
    providerFlagsCleared: membershipResult.affected ?? 0,
  }
}
