import type { DataSource } from 'typeorm'
import { isPracticeOrgTypeCode, type FeatureKey } from '@quiver/types'
import type { Principal } from '../../types/principal'
import { resolveMergedOrgAdmission } from '../authz/mergedOrgAdmission'
import { isOperator } from '../authz/operatorAccess'
import { FeatureAccessResolver } from '../featureAccess/FeatureAccessResolver'
import { resolveAssignedPracticesForAny } from '../featureAccess/resolveAssignedPractices'
import { resolveOpsScope, type OpsScopeResolution } from './resolveOpsScope'

export type ReadableOpsScopeOptions = {
  /**
   * Feature keys whose per-person regular-Network assignment narrows this scope.
   * Omit when computing structural portfolio visibility (e.g. session operational
   * scope count, advisory `no-operational-scope`, or non-IWMS features like VCP).
   */
  featureKeys?: readonly FeatureKey[]
}

/**
 * IWMS list, get, and record lookup set. Same merged admission writes use.
 * A read-level node stays readable. A stakeholder path does not, matching the
 * operations walk, which never follows a stakeholder edge.
 * Support-service coverage stays readable when the uncapped grant walk admits it.
 * The financial tree does not walk those edges.
 *
 * For regular Network principals (`orgType = 1`, `isPracticeGroup = false`),
 * when any key in `opts.featureKeys` is `networkAssigned`, the scope is further
 * narrowed to the practices covered by the principal's active assignment(s).
 */
export async function readableOpsScope(
  db: DataSource,
  principal: Principal,
  opts?: ReadableOpsScopeOptions,
): Promise<OpsScopeResolution | null> {
  const scope = await resolveOpsScope(db, principal.effectiveOrgId)
  if (scope == null) return null
  const kept = new Set<number>([scope.self.id])
  if (principal.homeFinancialTree == null) {
    const seeded = await resolveMergedOrgAdmission(db, {
      sourceOrgId: principal.orgId,
      targetOrgId: scope.self.id,
      isAdmin: principal.isAdmin,
      isPlatformAdmin: isOperator(principal),
    })
    if (seeded.tree != null) principal.homeFinancialTree = seeded.tree
  }
  for (const id of scope.scopeOrgIds) {
    if (id === scope.self.id) continue
    const resolved = await resolveMergedOrgAdmission(db, {
      sourceOrgId: principal.orgId,
      targetOrgId: id,
      isAdmin: principal.isAdmin,
      isPlatformAdmin: isOperator(principal),
      tree: principal.homeFinancialTree,
    })
    if (resolved.tree != null) principal.homeFinancialTree = resolved.tree
    const admission = resolved.admission
    if (admission != null && !admission.stakeholderReadOnly) kept.add(id)
  }
  let practices = scope.practices.filter((practice) => kept.has(practice.id))
  let scopeOrgIds = scope.scopeOrgIds.filter((id) => kept.has(id))
  let canOwnNetworkScope = scope.canOwnNetworkScope
  let operationalScopeOrgCount = isPracticeOrgTypeCode(scope.self.type) ? 1 : practices.length

  if (opts?.featureKeys != null && opts.featureKeys.length > 0) {
    const resolver = new FeatureAccessResolver(db, principal)
    const assigned = await resolveAssignedPracticesForAny(
      db,
      principal,
      opts.featureKeys,
      (key) => resolver.isRoleEligible(key),
    )
    if (assigned.kind === 'none') {
      practices = []
      scopeOrgIds = []
      canOwnNetworkScope = false
      operationalScopeOrgCount = 0
    } else if (assigned.kind === 'practices') {
      const allowedSet = new Set(assigned.practiceOrgIds)
      practices = practices.filter((practice) => allowedSet.has(practice.id))
      canOwnNetworkScope = false
      if (isPracticeOrgTypeCode(scope.self.type)) {
        scopeOrgIds = allowedSet.has(scope.self.id) ? [scope.self.id] : []
        operationalScopeOrgCount = allowedSet.has(scope.self.id) ? 1 : 0
      } else {
        scopeOrgIds = practices.map((practice) => practice.id)
        operationalScopeOrgCount = practices.length
      }
    }
  }

  return {
    ...scope,
    practices,
    scopeOrgIds,
    canOwnNetworkScope,
    operationalScopeOrgCount,
  }
}

export async function resolveReadableOpsScopeOrgIds(
  db: DataSource,
  principal: Principal,
  opts?: ReadableOpsScopeOptions,
): Promise<number[]> {
  const scope = await readableOpsScope(db, principal, opts)
  if (scope == null) return [principal.effectiveOrgId]
  return scope.scopeOrgIds
}
