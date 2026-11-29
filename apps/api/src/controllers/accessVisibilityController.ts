import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import { assertNonclinicalAccess } from '../services/authz/resolveNonclinicalScope'
import { channelFromPrincipal } from '../services/featureAccess/accessVisibilityScope'
import {
  getOrgFeatureHoldersReport,
  getUserAccessHistoryReport,
  getUserAccessReport,
  type VisibilityServiceError,
} from '../services/featureAccess/accessVisibilityService'
import { requirePrincipal } from '../util/principal'
import { requireSlugParam } from '../util/resourceSlug'

function auditW(req: Request): AuditLogWriter | undefined {
  return (req as Request & { audit?: AuditLogWriter }).audit
}

function sendError(res: Response, err: VisibilityServiceError): void {
  const type =
    err.status === 400
      ? PROBLEM_TYPES.badRequest
      : err.status === 403
        ? PROBLEM_TYPES.forbidden
        : PROBLEM_TYPES.notFound
  sendProblem(res, err.status, type, err.title, err.detail)
}

function queryStr(val: unknown): string | undefined {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined
}

export function createAccessVisibilityController(dataSource: DataSource): {
  getUserAccess: RequestHandler
  getOrgFeatureHolders: RequestHandler
  getUserAccessHistory: RequestHandler
} {
  return {
    getUserAccess: async (req, res) => {
      const p = requirePrincipal(req)
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) return

      const orgSlug = queryStr(req.query.orgSlug)
      const result = await getUserAccessReport(dataSource, p, userSlug, { orgSlug })
      if (!result.ok) {
        sendError(res, result)
        return
      }
      await auditW(req)?.log(
        {
          action: 'USER_ACCESS_READ',
          resourceType: 'user',
          resourceId: result.targetId,
          details: {
            userSlug: result.data.userSlug,
            ...(orgSlug != null ? { orgSlug } : {}),
            hatCount: result.data.hats.length,
            channel: channelFromPrincipal(p),
          },
        },
        p,
      )
      res.json(result.data)
    },

    getOrgFeatureHolders: async (req, res) => {
      const p = requirePrincipal(req)
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const orgSlug = requireSlugParam(req, res, 'Organization', 'format-only')
      if (orgSlug == null) return

      const featureKey = queryStr(req.query.featureKey)
      const practiceSlug = queryStr(req.query.practiceSlug)
      const result = await getOrgFeatureHoldersReport(dataSource, p, orgSlug, {
        featureKey,
        practiceSlug,
      })
      if (!result.ok) {
        sendError(res, result)
        return
      }
      await auditW(req)?.log(
        {
          action: 'ORG_FEATURE_HOLDERS_READ',
          resourceType: 'org',
          resourceId: result.targetId,
          details: {
            orgSlug: result.data.orgSlug,
            featureKey: result.data.featureKey,
            practiceSlug: result.data.practiceSlug,
            holderCount: result.data.holders.length,
            channel: channelFromPrincipal(p),
          },
        },
        p,
      )
      res.json(result.data)
    },

    getUserAccessHistory: async (req, res) => {
      const p = requirePrincipal(req)
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) return

      let limit: number | undefined
      const rawLimit = queryStr(req.query.limit)
      if (rawLimit != null) {
        const parsed = Number.parseInt(rawLimit, 10)
        if (!Number.isFinite(parsed) || parsed < 1 || parsed > 200) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid query',
            'limit must be an integer between 1 and 200',
          )
          return
        }
        limit = parsed
      }

      const result = await getUserAccessHistoryReport(dataSource, p, userSlug, {
        limit,
        cursor: queryStr(req.query.cursor),
        from: queryStr(req.query.from),
        to: queryStr(req.query.to),
        orgSlug: queryStr(req.query.orgSlug),
        action: queryStr(req.query.action),
      })
      if (!result.ok) {
        sendError(res, result)
        return
      }
      await auditW(req)?.log(
        {
          action: 'USER_ACCESS_HISTORY_READ',
          resourceType: 'user',
          resourceId: result.targetId,
          details: {
            userSlug: result.data.userSlug,
            returnedCount: result.data.items.length,
            channel: channelFromPrincipal(p),
          },
        },
        p,
      )
      res.json(result.data)
    },
  }
}
