import type { DataSource } from 'typeorm'
import type { OpsScopePracticesResponse } from '@quiver/types'
import { PROBLEM_TYPES, problemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { resolveOpsScope } from '../operational/resolveOpsScope'
import { readOk, type IwmsReadResult } from './readResult'

export type ListOpsScopePracticesQuery = Record<string, never>

export async function listOpsScopePractices(
  dataSource: DataSource,
  principal: Principal,
  _query: ListOpsScopePracticesQuery,
): Promise<IwmsReadResult<OpsScopePracticesResponse>> {
  const scope = await resolveOpsScope(dataSource, principal.effectiveOrgId)
  if (scope == null) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Organization not found')
  }

  const practices = scope.practices.map((pr) => ({
    orgId: pr.id,
    orgSlug: pr.slug,
    name: pr.name,
    ehrSystem: pr.ehrSystem ?? null,
    ehrPracticeId: pr.ehrPracticeId ?? null,
    isSelf: false,
  }))

  // When the effective org is itself a practice, resolveOpsScope returns an empty
  // practices array — surface self so the picker has a single option.
  if (scope.operationalScopeOrgCount > 0 && scope.practices.length === 0) {
    practices.push({
      orgId: scope.self.id,
      orgSlug: scope.self.slug,
      name: scope.self.name,
      ehrSystem: scope.self.ehrSystem ?? null,
      ehrPracticeId: scope.self.ehrPracticeId ?? null,
      isSelf: true,
    })
  }

  return readOk({
    practices,
    selfOrgId: scope.self.id,
    selfOrgSlug: scope.self.slug,
    selfName: scope.self.name,
    canOwnNetworkScope: scope.canOwnNetworkScope,
    operationalScopeOrgCount: scope.operationalScopeOrgCount,
  })
}
