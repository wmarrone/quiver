import type { DataSource } from 'typeorm'
import { appendAuditEvent } from './AuditLogWriter'

export type AuthAuditEvent = {
  action: string
  actorUserId: number | null
  actorOrgId: number
  resourceType: string
  resourceId: number
  details: Record<string, unknown>
  ipAddress: string
}

/**
 * @deprecated Prefer `appendAuditEvent` (AuditLogWriter) — kept for a thin compatibility alias.
 */
export async function writeAuthAudit(dataSource: DataSource, event: AuthAuditEvent): Promise<void> {
  await appendAuditEvent(dataSource, {
    action: event.action,
    actorUserId: event.actorUserId,
    actorOrgId: event.actorOrgId,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: event.details,
    ipAddress: event.ipAddress,
  })
}
