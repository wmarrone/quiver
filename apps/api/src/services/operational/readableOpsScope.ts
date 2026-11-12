import type { DataSource } from 'typeorm'
import { isPracticeOrgTypeCode } from '@quiver/types'
import type { Principal } from '../../types/principal'
import { resolveMergedOrgAdmission } from '../authz/mergedOrgAdmission'
import { isOperator } from '../authz/operatorAccess'
import { resolveOpsScope, type OpsScopeResolution } from './resolveOpsScope'

/**
 * IWMS list, get, and record lookup set. Same merged admission writes use.
 * A read-level node stays readable. A stakeholder path does not, matching the
 * operations walk, which never follows a stakeholder edge.
 * Support-service coverage is not kept on its own. The financial tree does not
 * walk those edges, so a covered practice stays readable only when the grant
 * walk admits it.
 */
export async function readableOpsScope(
  db: DataSource,
  principal: Principal,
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
  const practices = scope.practices.filter((practice) => kept.has(practice.id))
  return {
    ...scope,
    practices,
    scopeOrgIds: scope.scopeOrgIds.filter((id) => kept.has(id)),
    operationalScopeOrgCount: isPracticeOrgTypeCode(scope.self.type) ? 1 : practices.length,
  }
}

export async function resolveReadableOpsScopeOrgIds(
  db: DataSource,
  principal: Principal,
): Promise<number[]> {
  const scope = await readableOpsScope(db, principal)
  if (scope == null) return [principal.effectiveOrgId]
  return scope.scopeOrgIds
}
