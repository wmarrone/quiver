import {
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  isIwmsFeatureKey,
  orgUsesPracticeRoles,
  roleKeysForUser,
  type RoleKey,
} from '@quiver/types'
import type { EntityManager } from 'typeorm'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { diffOrgFeatureOverrides } from '../../util/featureAccessAuditDiff'
import { replaceOrgFeatureGrantsFromCells, type GrantCell } from './materializeOrgFeatureGrants'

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

async function loadOrgGrantCells(em: EntityManager, orgId: number): Promise<GrantCell[]> {
  const rows = await em.getRepository(OrgFeatureGrant).find({
    where: { orgId },
    order: { id: 'ASC' },
  })
  return rows.map((r) => ({ roleKey: r.roleKey, featureKey: r.featureKey, enabled: r.enabled }))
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
