import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { patchCdrEhrUserRequestSchema } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../audit/cdrAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import type { Principal } from '../types/principal'
import { assertOrgEligibleForCdrWrite, CdrOrgNotEligibleError } from '../services/cdrAccess'
import { createCdrEhrUserService } from '../services/cdr/cdrEhrUserService'
import { problems } from '../middleware/problemFactories'

function parseOptionalBool(v: unknown): boolean | null | 'invalid' {
  if (v == null || v === '') {
    return null
  }
  if (v === 'true' || v === true || v === '1') {
    return true
  }
  if (v === 'false' || v === false || v === '0') {
    return false
  }
  return 'invalid'
}

async function auditEhrUserUpdate(
  req: Request,
  p: Principal,
  ehrUserId: number,
  ehrUserSlug: string,
  previousIsProvider: boolean,
  isProvider: boolean,
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit == null) {
    return
  }
  await audit.log(
    {
      action: CDR_AUDIT_ACTIONS.ehrUser.update,
      resourceType: 'cdr_ehr_user',
      resourceId: ehrUserId,
      details: {
        ehrUserSlug,
        isProvider,
        isProviderOverridden: true,
        before: { isProvider: previousIsProvider },
        after: { isProvider },
      },
    },
    p,
  )
}

export function createCdrEhrUserController(dataSource: DataSource): {
  list: RequestHandler
  patch: RequestHandler
} {
  const service = createCdrEhrUserService(dataSource)

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }

      try {
        await assertOrgEligibleForCdrWrite(dataSource, p.effectiveOrgId)
      } catch (e) {
        if (e instanceof CdrOrgNotEligibleError) {
          problems.cdrOrgNotEligible(res)
          return
        }
        throw e
      }

      const isProviderFilter = parseOptionalBool(req.query.isProvider)
      if (isProviderFilter === 'invalid') {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'isProvider must be true or false',
        )
        return
      }

      const rows = await service.listForOrg(p.effectiveOrgId, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
        ...(isProviderFilter != null ? { isProvider: isProviderFilter } : {}),
      })
      res.json(rows)
    },

    patch: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }

      try {
        await assertOrgEligibleForCdrWrite(dataSource, p.effectiveOrgId)
      } catch (e) {
        if (e instanceof CdrOrgNotEligibleError) {
          problems.cdrOrgNotEligible(res)
          return
        }
        throw e
      }

      const slug = requireSlugParam(req, res, 'EHR user')
      if (slug == null) {
        return
      }

      const parsed = parseBody(req.body, patchCdrEhrUserRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }

      const result = await service.updateProvider(p.effectiveOrgId, slug, parsed.value.isProvider)
      if (result == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'EHR user not found')
        return
      }

      await auditEhrUserUpdate(
        req,
        p,
        result.updated.id,
        slug,
        result.previousIsProvider,
        parsed.value.isProvider,
      )
      res.json(result.updated)
    },
  }
}
