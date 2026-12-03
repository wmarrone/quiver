import type { Request, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { DocumentHostTypeKey } from '@quiver/types'
import type { Document } from '../../entities/Document'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../../middleware/problemJson'
import { hostVisibleInNonclinicalScope } from '../authz/nonclinicalHostScope'
import { sendOutOfUnitScopeNotFound } from '../authz/resolveNonclinicalScope'
import {
  findDocumentInOpsScope,
  hostFeatureProblem,
  hostTypeKey,
  statusKey,
} from '../iwmsReads/documents'
import { assertStaffDocumentReadable } from '../staff/staffDocumentHost'
import type { Principal } from '../../types/principal'

export async function logHostFeatureDenial(
  req: Request,
  principal: Principal,
  reason: string,
): Promise<void> {
  const audit = req.audit
  if (audit == null) return
  await audit.log(
    {
      action: 'AUTHZ_FORBIDDEN',
      resourceType: 'authorization',
      resourceId: principal.userId,
      details: { reason },
    },
    principal,
  )
}

export async function assertHostFeature(
  dataSource: DataSource,
  principal: Principal,
  hostType: DocumentHostTypeKey,
  req: Request,
  res: Response,
  opts?: { hostOrgId?: number },
): Promise<boolean> {
  const denied = await hostFeatureProblem(dataSource, principal, hostType, opts)
  if (denied == null) return true
  await logHostFeatureDenial(req, principal, denied.featureGateReason)
  sendProblemResult(res, denied)
  return false
}

export function sendDocumentNotFound(res: Response): void {
  sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Document not found')
}

/** Pending rows are 409 on web content and 404 on the agent download link. */
export async function loadDocumentForGet(
  dataSource: DataSource,
  req: Request,
  res: Response,
  slug: string,
  pendingAs: 404 | 409,
): Promise<Document | null> {
  const principal = req.principal
  if (principal == null) return null
  const row = await findDocumentInOpsScope(dataSource, slug, principal)
  if (row == null || row.deactivatedAt != null) {
    sendDocumentNotFound(res)
    return null
  }
  const hostType = hostTypeKey(row.hostType)
  if (
    !(await assertHostFeature(dataSource, principal, hostType, req, res, { hostOrgId: row.orgId }))
  ) {
    return null
  }
  const visible = await hostVisibleInNonclinicalScope(
    dataSource,
    principal.nonclinicalScope,
    hostType,
    row.hostId,
    row.orgId,
  )
  if (!visible) {
    sendOutOfUnitScopeNotFound(res, 'Document not found')
    return null
  }
  if (hostType === 'staff') {
    const staffDenied = await assertStaffDocumentReadable(dataSource, principal, row.hostId)
    if (staffDenied != null) {
      sendProblemResult(res, staffDenied)
      return null
    }
  }
  if (statusKey(row.status) === 'stored') return row
  if (pendingAs === 404) {
    sendDocumentNotFound(res)
    return null
  }
  sendProblem(
    res,
    409,
    PROBLEM_TYPES.conflict,
    'Document not ready',
    'Confirm the upload before downloading.',
  )
  return null
}
