import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  createFeatureAssignmentRequestSchema,
  patchFeatureAssignmentRequestSchema,
} from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import { assertNonclinicalAccess } from '../services/authz/resolveNonclinicalScope'
import {
  createMembershipFeatureAssignment,
  listMembershipFeatureAssignments,
  patchFeatureAssignment,
  revokeFeatureAssignment,
  type AssignmentServiceError,
} from '../services/featureAccess/featureAssignmentService'
import type { Principal } from '../types/principal'
import { requirePrincipal } from '../util/principal'
import { parseBoolQuery } from '../util/requestQuery'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { parseBody } from '../util/zodBody'

function auditW(req: Request): AuditLogWriter | undefined {
  return (req as Request & { audit?: AuditLogWriter }).audit
}

function problemTypeForStatus(status: AssignmentServiceError['status']): string {
  switch (status) {
    case 400:
      return PROBLEM_TYPES.badRequest
    case 403:
      return PROBLEM_TYPES.forbidden
    case 404:
      return PROBLEM_TYPES.notFound
    case 409:
      return PROBLEM_TYPES.conflict
  }
}

async function sendError(
  req: Request,
  res: Response,
  principal: Principal,
  err: AssignmentServiceError,
): Promise<void> {
  if (err.auditDenial != null) {
    await auditW(req)?.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: err.auditDenial.resourceId,
        details: {
          reason: err.auditDenial.reason,
          ...(err.auditDenial.details ?? {}),
        },
      },
      principal,
    )
  }
  sendProblem(res, err.status, problemTypeForStatus(err.status), err.title, err.detail)
}

export function createFeatureAssignmentController(dataSource: DataSource): {
  listForMembership: RequestHandler
  createForMembership: RequestHandler
  patch: RequestHandler
  revoke: RequestHandler
} {
  return {
    listForMembership: async (req, res) => {
      const p = requirePrincipal(req)
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) return
      const orgSlug = parseResourceSlugParam(req.params['orgSlug'])
      if (orgSlug === 'invalid' || orgSlug == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Organization slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const includeRevoked = parseBoolQuery(req.query.includeRevoked)
      const result = await listMembershipFeatureAssignments(dataSource, p, userSlug, orgSlug, {
        includeRevoked,
      })
      if (!result.ok) {
        await sendError(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    createForMembership: async (req, res) => {
      const p = requirePrincipal(req)
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const userSlug = requireSlugParam(req, res, 'User', 'format-only')
      if (userSlug == null) return
      const orgSlug = parseResourceSlugParam(req.params['orgSlug'])
      if (orgSlug === 'invalid' || orgSlug == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Organization slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const parsed = parseBody(req.body, createFeatureAssignmentRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const result = await createMembershipFeatureAssignment(
        dataSource,
        p,
        userSlug,
        orgSlug,
        parsed.value,
      )
      if (!result.ok) {
        await sendError(req, res, p, result)
        return
      }
      if (result.audit != null) {
        await auditW(req)?.log(
          {
            action: result.audit.action,
            resourceType: 'user',
            resourceId: result.audit.userId,
            effectiveOrgId: result.audit.networkOrgId,
            details: result.audit.details,
          },
          p,
        )
      }
      res.status(result.statusCode ?? 201).json(result.data)
    },

    patch: async (req, res) => {
      const p = requirePrincipal(req)
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Feature assignment', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, patchFeatureAssignmentRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const result = await patchFeatureAssignment(dataSource, p, slug, parsed.value)
      if (!result.ok) {
        await sendError(req, res, p, result)
        return
      }
      if (result.audit != null) {
        await auditW(req)?.log(
          {
            action: result.audit.action,
            resourceType: 'user',
            resourceId: result.audit.userId,
            effectiveOrgId: result.audit.networkOrgId,
            details: result.audit.details,
          },
          p,
        )
      }
      res.json(result.data)
    },

    revoke: async (req, res) => {
      const p = requirePrincipal(req)
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'Feature assignment', 'format-or-missing')
      if (slug == null) return
      const result = await revokeFeatureAssignment(dataSource, p, slug)
      if (!result.ok) {
        await sendError(req, res, p, result)
        return
      }
      if (result.audit != null) {
        await auditW(req)?.log(
          {
            action: result.audit.action,
            resourceType: 'user',
            resourceId: result.audit.userId,
            effectiveOrgId: result.audit.networkOrgId,
            details: result.audit.details,
          },
          p,
        )
      }
      res.json(result.data)
    },
  }
}
