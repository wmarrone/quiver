import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { assignableMasterDataQuerySchema } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertNonclinicalAccess } from '../services/authz/resolveNonclinicalScope'
import { listOpsScopePractices } from '../services/iwmsReads/opsScopePractices'
import { listAssignableMasterData } from '../services/masterData/assignableMasterData'
import { resolveOpsWriteTarget } from '../services/operational/opsScopeWriteTarget'
import { parseQuery } from '../util/zodBody'
import { sendIwmsRead } from './sendIwmsRead'

export function createOpsScopeController(dataSource: DataSource): {
  listPractices: RequestHandler
  assignableMasterData: RequestHandler
} {
  return {
    listPractices: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const result = await listOpsScopePractices(dataSource, p, {})
      await sendIwmsRead(req, res, p, result)
    },

    /** Contract and license pickers. Same admission as contract and license create. */
    assignableMasterData: async (req, res) => {
      const p = req.principal
      if (p == null) {
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      const parsed = parseQuery(req.query, assignableMasterDataQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ...(parsed.value.networkWide === 'true'
          ? { networkWide: true }
          : { ownerPracticeSlug: parsed.value.ownerPracticeSlug }),
        featureKeys: ['operational.facilities.manage'],
        res,
      })
      if (target == null) return
      res.json(
        await listAssignableMasterData(dataSource, {
          owner: { id: target.ownerOrgId, slug: target.ownerOrgSlug, name: target.ownerName },
          effectiveOrgId: p.effectiveOrgId,
          include: 'vendors-and-contacts',
        }),
      )
    },
  }
}
