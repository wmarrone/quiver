import {
  ORG_TYPE_BY_KEY,
  orgUsesAssignmentPracticePortfolio,
  personAssignmentScope,
  type FeatureKey,
} from '@quiver/types'
import { In, IsNull, type DataSource, type EntityManager } from 'typeorm'
import { UserFeatureAssignment } from '../../entities/UserFeatureAssignment'
import { UserFeatureAssignmentPractice } from '../../entities/UserFeatureAssignmentPractice'
import type { Principal } from '../../types/principal'
import { resolveOpsScope } from '../operational/resolveOpsScope'
import { FeatureAccessResolver } from './FeatureAccessResolver'
import { isNetworkAssignedCatalogFeature } from './networkAssignedCatalog'

const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

type Db = DataSource | EntityManager

export type ActiveFeatureAssignmentEntry = {
  assignment: UserFeatureAssignment
  practiceOrgIds: Set<number>
}

export type AssignedPracticeScope =
  | { kind: 'unrestricted' }
  | { kind: 'practices'; practiceOrgIds: number[] }
  | { kind: 'none' }

export function isRegularNetworkPrincipal(principal: Principal | null | undefined): boolean {
  return (
    principal != null &&
    principal.orgType === NETWORK_ORG_TYPE &&
    principal.orgIsPracticeGroup !== true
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

export async function resolveNetworkActivePracticeIds(
  db: Db,
  networkOrgId: number,
): Promise<Set<number>> {
  const scope = await resolveOpsScope(db, networkOrgId)
  if (scope == null) return new Set<number>()
  return new Set(scope.practices.map((p) => p.id))
}

function keyUsesPracticePortfolioFilter(principal: Principal, featureKey: FeatureKey): boolean {
  if (!orgUsesAssignmentPracticePortfolio(principal.orgType)) return false
  const scope = personAssignmentScope(featureKey)
  if (scope === 'all-orgs') return true
  return isRegularNetworkPrincipal(principal) && isNetworkAssignedCatalogFeature(featureKey)
}

/**
 * Resolves the practice scope granted to a principal for a single feature key.
 * Hats without a practice portfolio, and keys that are not per-person there, return `unrestricted`.
 */
export async function resolveAssignedPractices(
  dataSource: DataSource,
  principal: Principal,
  featureKey: FeatureKey,
): Promise<AssignedPracticeScope> {
  return resolveAssignedPracticesForAny(dataSource, principal, [featureKey])
}

/**
 * Resolves the union of practice scopes granted to a principal across any of `featureKeys`
 * that the principal holds.
 *
 * - A key that does not use practice-portfolio assignment on this hat → `{ kind: 'unrestricted' }`
 *   when it is the only kind of key in the list, or when mixed with a portfolio-scoped key.
 * - Any granted portfolio-scoped key with `allPractices = true` → `{ kind: 'unrestricted' }`.
 * - Otherwise, the intersection of the unioned assignment practices with active practices.
 */
export async function resolveAssignedPracticesForAny(
  dataSource: DataSource,
  principal: Principal,
  featureKeys: readonly FeatureKey[],
): Promise<AssignedPracticeScope> {
  if (featureKeys.length === 0) {
    return { kind: 'none' }
  }

  const resolver = new FeatureAccessResolver(dataSource, principal)
  const grantedScoped: FeatureKey[] = []
  let grantedUnscoped = false
  for (const key of featureKeys) {
    if (!(await resolver.isRoleEligible(key))) continue
    if (keyUsesPracticePortfolioFilter(principal, key)) grantedScoped.push(key)
    else grantedUnscoped = true
  }
  if (grantedUnscoped) {
    return { kind: 'unrestricted' }
  }
  if (grantedScoped.length === 0) {
    const anyScoped = featureKeys.some((key) => keyUsesPracticePortfolioFilter(principal, key))
    return anyScoped ? { kind: 'none' } : { kind: 'unrestricted' }
  }

  const assignments = await loadActiveFeatureAssignments(
    dataSource,
    principal.userId,
    principal.orgId,
  )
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
