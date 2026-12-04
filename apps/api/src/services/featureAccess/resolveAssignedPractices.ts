import { personAssignmentFor, type FeatureKey } from '@quiver/types'
import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import { Location } from '../../entities/Location'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../entities/UserFeatureAssignmentPractice'
import type { Principal } from '../../types/principal'
import { inScopeLocationIds } from '../authz/resolveNonclinicalScope'
import { resolveOpsScope } from '../operational/resolveOpsScope'
import { personAssignmentDecision } from './networkAssignedCatalog'

const assignmentLoads = new WeakMap<
  Principal,
  Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>>
>()

type Db = DataSource | EntityManager

export type ActiveFeatureAssignmentEntry = {
  assignment: UserFeatureAssignment
  practiceOrgIds: Set<number>
}

export type AssignedPracticeScope =
  | { kind: 'unrestricted' }
  | { kind: 'practices'; practiceOrgIds: number[] }
  | { kind: 'none' }

/**
 * The caller already proved the key is granted. Practice scope must not query the grant store again.
 */
export const eligibilityAlreadyGranted = async (): Promise<boolean> => true

export type RoleEligibility = (key: FeatureKey) => Promise<boolean>

export function isRegularNetworkPrincipal(principal: Principal | null | undefined): boolean {
  return (
    principal != null &&
    personAssignmentFor(
      'operational.facilities.manage',
      principal.orgType,
      principal.orgIsPracticeGroup === true,
    ).required
  )
}

export async function loadActiveFeatureAssignments(
  db: Db,
  userId: number,
  orgId: number,
): Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>> {
  const rows = await db.getRepository(UserFeatureAssignment).find({
    where: { userId, orgId, revokedAt: IsNull() },
  })
  const result = new Map<FeatureKey, ActiveFeatureAssignmentEntry>()
  if (rows.length === 0) return result

  const subsetIds = rows.filter((r) => !r.allPractices).map((r) => r.id)
  const practiceIdsByAssignment = new Map<number, Set<number>>()
  if (subsetIds.length > 0) {
    const practiceRows = await db.getRepository(UserFeatureAssignmentPractice).find({
      where: { assignmentId: In(subsetIds) },
    })
    for (const pr of practiceRows) {
      let set = practiceIdsByAssignment.get(pr.assignmentId)
      if (set == null) {
        set = new Set<number>()
        practiceIdsByAssignment.set(pr.assignmentId, set)
      }
      set.add(pr.practiceOrgId)
    }
  }

  for (const row of rows) {
    result.set(row.featureKey as FeatureKey, {
      assignment: row,
      practiceOrgIds: practiceIdsByAssignment.get(row.id) ?? new Set<number>(),
    })
  }
  return result
}

/**
 * One assignment read per principal. The feature guard and a later practice-scope
 * call on the same request share it. A new request builds a new principal.
 */
export function loadActiveFeatureAssignmentsForPrincipal(
  db: Db,
  principal: Principal,
): Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>> {
  const hit = assignmentLoads.get(principal)
  if (hit != null) return hit
  const pending = loadActiveFeatureAssignments(db, principal.userId, principal.orgId)
  assignmentLoads.set(principal, pending)
  return pending
}

export async function resolveNetworkActivePracticeIds(
  db: Db,
  networkOrgId: number,
): Promise<Set<number>> {
  const scope = await resolveOpsScope(db, networkOrgId)
  if (scope == null) return new Set<number>()
  return new Set(scope.practices.map((p) => p.id))
}

function narrowsToPracticeList(principal: Principal, featureKey: FeatureKey): boolean {
  const decision = personAssignmentDecision(
    featureKey,
    principal.orgType,
    principal.orgIsPracticeGroup === true,
  )
  return decision.required && decision.scope === 'practice-list'
}

/**
 * Practice scope for one key. `isRoleEligible` is not called when the key cannot
 * narrow this hat, so that path does no I/O.
 *
 * `unrestricted` means practice scope does not apply: no requested key is a
 * practice list on this hat, or a granted key is not limited to a practice list.
 * Callers that have not already granted a key must not treat `unrestricted` as
 * "this person may see every practice." `none` means a practice-list key was
 * requested and nothing granted covers a practice.
 */
export async function resolveAssignedPractices(
  dataSource: DataSource,
  principal: Principal,
  featureKey: FeatureKey,
  isRoleEligible: RoleEligibility = eligibilityAlreadyGranted,
): Promise<AssignedPracticeScope> {
  return resolveAssignedPracticesForAny(dataSource, principal, [featureKey], isRoleEligible)
}

export async function resolveAssignedPracticesForAny(
  dataSource: DataSource,
  principal: Principal,
  featureKeys: readonly FeatureKey[],
  isRoleEligible: RoleEligibility,
): Promise<AssignedPracticeScope> {
  if (featureKeys.length === 0) {
    return { kind: 'none' }
  }

  const narrowable = featureKeys.filter((key) => narrowsToPracticeList(principal, key))
  if (narrowable.length === 0) {
    return { kind: 'unrestricted' }
  }

  const grantedScoped: FeatureKey[] = []
  let grantedUnscoped = false
  for (const key of featureKeys) {
    if (!(await isRoleEligible(key))) continue
    if (narrowable.includes(key)) grantedScoped.push(key)
    else grantedUnscoped = true
  }
  if (grantedUnscoped) {
    return { kind: 'unrestricted' }
  }
  if (grantedScoped.length === 0) {
    return { kind: 'none' }
  }

  const assignments = await loadActiveFeatureAssignmentsForPrincipal(dataSource, principal)
  const unionPracticeIds = new Set<number>()
  for (const key of grantedScoped) {
    const entry = assignments.get(key)
    if (entry == null) continue
    if (entry.assignment.allPractices) {
      return { kind: 'unrestricted' }
    }
    for (const practiceId of entry.practiceOrgIds) {
      unionPracticeIds.add(practiceId)
    }
  }

  if (unionPracticeIds.size === 0) {
    return { kind: 'none' }
  }

  const activePracticeIds = await resolveNetworkActivePracticeIds(dataSource, principal.orgId)
  const effective = [...unionPracticeIds].filter((id) => activePracticeIds.has(id))
  if (effective.length === 0) {
    return { kind: 'none' }
  }
  return { kind: 'practices', practiceOrgIds: effective }
}

/**
 * Location ids the person may read for `featureKey`.
 * `null` means no practice-list limit (still intersect the caller with nonclinical scope if it returns null).
 * An empty array means the person has no practice in scope.
 */
export async function resolveAssignedLocationIds(
  dataSource: DataSource,
  principal: Principal,
  featureKey: FeatureKey,
  isRoleEligible: RoleEligibility = eligibilityAlreadyGranted,
): Promise<number[] | null> {
  const nonclinical = inScopeLocationIds(principal.nonclinicalScope)
  const assigned = await resolveAssignedPractices(dataSource, principal, featureKey, isRoleEligible)
  if (assigned.kind === 'unrestricted') return nonclinical
  if (assigned.kind === 'none') return []
  const locs = await dataSource.getRepository(Location).find({
    where: { orgId: In(assigned.practiceOrgIds), deactivatedAt: IsNull() },
    select: ['id'],
  })
  const assignedIds = locs.map((row) => row.id)
  if (nonclinical == null) return assignedIds
  const allowed = new Set(nonclinical)
  return assignedIds.filter((id) => allowed.has(id))
}
