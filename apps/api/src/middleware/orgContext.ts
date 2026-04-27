import type { RequestHandler } from 'express'
import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { Org } from '../entities/Org'
import { appendAuditEvent, type AuditLogWriter } from '../services/audit/AuditLogWriter'
import { CrossOrgAccessResolver } from '../services/authz/CrossOrgAccessResolver'
import type { Principal } from '../types/principal'
import { PROBLEM_TYPES, sendProblem } from './problemJson'
import type { Request } from 'express'

const platformOrgType = ORG_TYPE_BY_KEY.get('platform')?.code
if (platformOrgType == null) {
  throw new Error('Missing platform org type in ORG_TYPE_BY_KEY')
}

function clientIp(req: Request): string {
  const xf = req.headers['x-forwarded-for']
  const fromHeader = typeof xf === 'string' ? xf.split(',')[0]?.trim() : null
  return fromHeader && fromHeader.length > 0 ? fromHeader : (req.ip ?? '0.0.0.0')
}

/**
 * `X-Org-Context: <org-slug>` — if present, may switch `principal.effective*` to another org
 * the user may access (graph or platform admin). 403 + audit on denial.
 */
export function createOrgContextMiddleware(dataSource: DataSource): RequestHandler {
  return async (req, res, next) => {
    const reqExt = req as Request & { principal: Principal; audit?: AuditLogWriter }
    const p = reqExt.principal
    if (p == null) {
      next()
      return
    }
    const raw = reqExt.headers['x-org-context']
    const headerSlug = typeof raw === 'string' ? raw.trim() : ''
    if (headerSlug.length === 0) {
      next()
      return
    }
    if (headerSlug === p.orgSlug) {
      next()
      return
    }
    const orgRepo = dataSource.getRepository(Org)
    const target = await orgRepo.findOne({ where: { slug: headerSlug, deactivatedAt: IsNull() } })
    if (target == null) {
      if (reqExt.audit) {
        await reqExt.audit.log(
          {
            action: 'ACCESS_DENIED',
            resourceType: 'authorization',
            resourceId: 0,
            details: { reason: 'org_context_target', requestedOrgSlug: headerSlug },
          },
          p,
        )
      } else {
        await appendAuditEvent(dataSource, {
          action: 'ACCESS_DENIED',
          actorUserId: p.userId,
          actorOrgId: p.orgId,
          resourceType: 'authorization',
          resourceId: 0,
          details: { reason: 'org_context_target', requestedOrgSlug: headerSlug },
          ipAddress: clientIp(reqExt),
        })
      }
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.crossOrgDenied,
        'Invalid organization context',
        'The requested organization does not exist or is inactive.',
      )
      return
    }
    if (target.id === p.orgId) {
      next()
      return
    }
    const isPlatformAdmin = p.isAdmin && p.orgType === platformOrgType
    const resolver = new CrossOrgAccessResolver(dataSource)
    const allowed = await resolver.canAccessOrg(p.orgId, target.id, {
      isAdmin: p.isAdmin,
      isPlatformAdmin,
    })
    if (!allowed) {
      if (reqExt.audit) {
        await reqExt.audit.log(
          {
            action: 'CROSS_ORG_DENIED',
            resourceType: 'organization',
            resourceId: target.id,
            details: { requestedOrgSlug: headerSlug, homeOrgId: p.orgId },
          },
          p,
        )
      } else {
        await appendAuditEvent(dataSource, {
          action: 'CROSS_ORG_DENIED',
          actorUserId: p.userId,
          actorOrgId: p.orgId,
          resourceType: 'organization',
          resourceId: target.id,
          details: { requestedOrgSlug: headerSlug, homeOrgId: p.orgId },
          ipAddress: clientIp(reqExt),
        })
      }
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.crossOrgDenied,
        'Cross-organization access denied',
        'You are not allowed to act in the requested organization context.',
      )
      return
    }
    p.effectiveOrgId = target.id
    p.effectiveOrgSlug = target.slug
    p.effectiveOrgType = target.type
    p.isCrossOrg = true
    next()
  }
}
