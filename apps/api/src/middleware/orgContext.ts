import type { RequestHandler } from 'express'
import { IsNull } from 'typeorm'
import type { DataSource } from 'typeorm'
import { Org } from '../entities/Org'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import { CrossOrgAccessResolver } from '../services/authz/CrossOrgAccessResolver'
import { isOperator } from '../services/authz/operatorAccess'
import { mergeFinancialEntry, VcpOrgRollupService } from '../services/vcp/vcpOrgRollupService'
import {
  UNRESTRICTED_NONCLINICAL_SCOPE,
  intersectNonclinicalScopeWithOrg,
} from '../services/authz/resolveNonclinicalScope'
import type { Principal } from '../types/principal'
import { PROBLEM_TYPES, sendProblem } from './problemJson'
import type { Request } from 'express'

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
      await recordAuditEvent(
        { dataSource, request: reqExt, principal: p },
        {
          action: 'ACCESS_DENIED',
          resourceType: 'authorization',
          resourceId: 0,
          details: { reason: 'org_context_target', requestedOrgSlug: headerSlug },
        },
      )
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
    const resolver = new CrossOrgAccessResolver(dataSource)
    const grants = await resolver.resolveAccess(p.orgId, target.id, {
      isAdmin: p.isAdmin,
      isPlatformAdmin: isOperator(p),
    })
    const tree = await new VcpOrgRollupService(dataSource).authorizedFinancialTree(p.orgId, {
      isAdmin: p.isAdmin,
    })
    const financial = tree.nodesByOrgId.get(target.id) ?? null
    const entry = mergeFinancialEntry(grants[0] ?? null, financial)
    if (entry == null) {
      await recordAuditEvent(
        { dataSource, request: reqExt, principal: p },
        {
          action: 'CROSS_ORG_DENIED',
          resourceType: 'organization',
          resourceId: target.id,
          details: { requestedOrgSlug: headerSlug, homeOrgId: p.orgId },
        },
      )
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
    p.canAccessPhi = entry.canAccessPhi
    p.stakeholderEntry = financial != null && financial.canAccessPhi === false
    if (isOperator(p)) {
      p.nonclinicalScope = UNRESTRICTED_NONCLINICAL_SCOPE
    } else if (p.nonclinicalScope.kind === 'units') {
      p.nonclinicalScope = await intersectNonclinicalScopeWithOrg(
        dataSource,
        p.nonclinicalScope,
        target.id,
      )
    }
    next()
  }
}
