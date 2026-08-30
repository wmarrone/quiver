import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import type { OpsScopePracticesResponse } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveOpsScope } from '../services/operational/resolveOpsScope'

export function createOpsScopeController(dataSource: DataSource): {
  listPractices: RequestHandler
} {
  return {
    listPractices: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const scope = await resolveOpsScope(dataSource, p.effectiveOrgId)
      if (scope == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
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

      const body: OpsScopePracticesResponse = {
        practices,
        selfOrgId: scope.self.id,
        selfOrgSlug: scope.self.slug,
        selfName: scope.self.name,
        canOwnNetworkScope: scope.canOwnNetworkScope,
        operationalScopeOrgCount: scope.operationalScopeOrgCount,
      }
      res.json(body)
    },
  }
}
