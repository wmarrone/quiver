import type { DataSource } from 'typeorm'
import type { Request } from 'express'
import type { Principal } from '../../types/principal'
import type {
  AuditLogWriter} from './AuditLogWriter';
import {
  appendAuditEvent,
  type AuditLogEvent,
  buildAuditLogRowFromHttpRequest,
  insertAppendOnlyAuditLogRow,
} from './AuditLogWriter'

/** Full audit row shape including client IP (e.g. auth callback logging). */
export type AuthAuditEvent = {
  action: string
  actorUserId: number | null
  actorOrgId: number
  resourceType: string
  resourceId: number
  details: Record<string, unknown>
  ipAddress: string
}

export type RecordAuditDeps = {
  dataSource: DataSource
  request?: Request
  principal?: Principal | null
  /**
   * When set (e.g. onAuth callback with audit writer), this path runs first.
   */
  boundWriter?: AuditLogWriter | null
  /**
   * When there is no HTTP `request` and no `boundWriter`, `appendAuditEvent` uses this IP.
   */
  ipAddress?: string
}

/**
 * Single entry for recording audit events: uses `req.audit` when present, otherwise
 * builds a row from the request, or appends without HTTP context (pre-login / jobs).
 */
export async function recordAuditEvent(deps: RecordAuditDeps, event: AuditLogEvent): Promise<void> {
  if (deps.boundWriter) {
    await deps.boundWriter.log(event, deps.principal ?? null)
    return
  }
  if (deps.request) {
    const w = (deps.request as Request & { audit?: AuditLogWriter }).audit
    if (w) {
      await w.log(event, deps.principal)
      return
    }
    const row = buildAuditLogRowFromHttpRequest(deps.request, event, deps.principal)
    await insertAppendOnlyAuditLogRow(deps.dataSource, row)
    return
  }
  const ip = deps.ipAddress
  if (ip == null) {
    throw new Error(
      'recordAuditEvent: ipAddress is required when request is absent and boundWriter is not set',
    )
  }
  if (event.actorOrgId == null) {
    throw new Error('recordAuditEvent: actorOrgId is required for append-only path')
  }
  await appendAuditEvent(deps.dataSource, {
    action: event.action,
    actorUserId: event.actorUserId ?? null,
    actorOrgId: event.actorOrgId,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: event.details ?? {},
    ipAddress: ip,
  })
}
