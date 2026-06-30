import type { Request } from 'express'
import type { DataSource } from 'typeorm'
import {
  appendAuditEvent,
  type AuditLogEvent,
  buildAuditLogRowFromHttpRequest,
  insertAppendOnlyAuditLogRow,
} from './AuditLogWriter'
import { WORKFLOW_AUDIT_RESOURCE_TYPES } from '../../audit/workflowAuditActions'

export type GuestAuditEvent = AuditLogEvent & {
  actorGrantId: number
  ownerOrgId: number
}

export async function recordGuestAuditEvent(
  dataSource: DataSource,
  req: Request,
  event: GuestAuditEvent,
): Promise<void> {
  const audit = req.audit
  if (audit != null) {
    const row = buildAuditLogRowFromHttpRequest(req, {
      ...event,
      actorUserId: null,
      actorOrgId: event.ownerOrgId,
    })
    row.actorGrantId = event.actorGrantId
    row.effectiveOrgId = event.ownerOrgId
    await insertAppendOnlyAuditLogRow(dataSource, row)
    return
  }
  await appendAuditEvent(dataSource, {
    action: event.action,
    actorUserId: null,
    actorOrgId: event.ownerOrgId,
    effectiveOrgId: event.ownerOrgId,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: { ...(event.details ?? {}), actorGrantId: event.actorGrantId },
    ipAddress: req.ip ?? '0.0.0.0',
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    requestPath: req.originalUrl?.split('?')[0] ?? req.url,
    requestMethod: req.method,
  })
}

export { WORKFLOW_AUDIT_RESOURCE_TYPES }
