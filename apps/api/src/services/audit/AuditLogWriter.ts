import { randomBytes } from 'node:crypto'
import type { DataSource, QueryDeepPartialEntity } from 'typeorm'
import type { Request } from 'express'
import { getAppendOnlyAuditLogRepository } from '../../repositories/auditLogRepository'
import { AuditLog } from '../../entities/AuditLog'
import type { Principal } from '../../types/principal'

export type AuditLogEvent = {
  action: string
  resourceType: string
  resourceId: number
  details?: Record<string, unknown> | null
  /** Override when the actor is not the session user (e.g. system / login failure). */
  actorUserId?: number | null
  actorOrgId?: number
}

const SENSITIVE_KEY = /password|token|secret|^(.*_secret)$/i

function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_KEY.test(key)) {
    return true
  }
  const lower = key.toLowerCase()
  return (
    lower.includes('password') ||
    lower.includes('token') ||
    lower.includes('secret') ||
    lower.endsWith('_secret')
  )
}

/**
 * Strips values for sensitive key names; nested objects are redacted one level.
 */
export function redactDetails(
  details: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (details == null) {
    return {}
  }
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(details)) {
    if (isSensitiveKey(k)) {
      out[k] = '[REDACTED]'
    } else if (v != null && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = redactDetails(v as Record<string, unknown>)
    } else {
      out[k] = v
    }
  }
  return out
}

export class AuditLogWriter {
  constructor(
    private readonly dataSource: DataSource,
    private readonly getRequest: () => Request,
  ) {}

  /**
   * Appends a row synchronously (awaits the insert). v1: always sync.
   */
  async log(event: AuditLogEvent, principal?: Principal | null): Promise<void> {
    const req = this.getRequest()
    const p = principal ?? (req as Request & { principal?: Principal }).principal
    const actorUserId =
      event.actorUserId !== undefined ? event.actorUserId : p != null ? p.userId : null
    const actorOrgId = event.actorOrgId ?? p?.orgId
    if (actorOrgId == null) {
      throw new Error('AuditLogWriter: missing actor org id')
    }
    const effectiveOrgCol = p != null ? (p.effectiveOrgId ?? p.orgId) : actorOrgId
    const uaHeader = req.headers['user-agent']
    const userAgentCol =
      typeof uaHeader === 'string' && uaHeader.length > 0 ? uaHeader.slice(0, 512) : null
    const rawPath = req.originalUrl?.split('?')[0] ?? req.url?.split('?')[0] ?? ''
    const requestPathCol = rawPath.length > 0 ? rawPath.slice(0, 2048) : null
    const requestMethodCol = (req.method ?? 'GET').slice(0, 16)
    const requestIdHeader = req.headers['x-request-id']
    const requestId =
      typeof requestIdHeader === 'string' && requestIdHeader.length > 0
        ? requestIdHeader
        : randomBytes(8).toString('hex')
    const baseDetails = redactDetails(event.details ?? undefined)
    delete baseDetails.effectiveOrgId
    delete baseDetails.userAgent
    delete baseDetails.requestPath
    delete baseDetails.requestMethod
    const details: Record<string, unknown> = {
      ...baseDetails,
      requestId,
    }
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : null) || req.ip
    const ipAddress = ip && ip.length > 0 ? ip : '0.0.0.0'

    const row = {
      actorUserId,
      actorOrgId,
      effectiveOrgId: effectiveOrgCol,
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      details,
      userAgent: userAgentCol,
      requestPath: requestPathCol,
      requestMethod: requestMethodCol,
      ipAddress,
    }
    const repo = getAppendOnlyAuditLogRepository(this.dataSource)
    await repo.insert(row as QueryDeepPartialEntity<AuditLog>)
  }
}

/**
 * For auth flows and jobs without a `Principal` (pre-login events).
 */
export async function appendAuditEvent(
  dataSource: DataSource,
  event: {
    action: string
    actorUserId: number | null
    actorOrgId: number
    resourceType: string
    resourceId: number
    details: Record<string, unknown>
    ipAddress: string
    effectiveOrgId?: number | null
    userAgent?: string | null
    requestPath?: string | null
    requestMethod?: string | null
  },
): Promise<void> {
  // Same as legacy `writeAuthAudit`: use base repository so test doubles need only `insert`.
  // Use `getAppendOnlyAuditLogRepository` from application code for `AuditLogWriter.log`.
  const d = redactDetails({ ...event.details })
  delete d.effectiveOrgId
  delete d.userAgent
  delete d.requestPath
  delete d.requestMethod
  const repo = dataSource.getRepository(AuditLog)
  await repo.insert({
    actorUserId: event.actorUserId,
    actorOrgId: event.actorOrgId,
    effectiveOrgId: event.effectiveOrgId ?? event.actorOrgId,
    action: event.action,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details: d as Record<string, unknown>,
    userAgent:
      event.userAgent != null && event.userAgent.length > 0 ? event.userAgent.slice(0, 512) : null,
    requestPath:
      event.requestPath != null && event.requestPath.length > 0
        ? event.requestPath.slice(0, 2048)
        : null,
    requestMethod:
      event.requestMethod != null && event.requestMethod.length > 0
        ? event.requestMethod.slice(0, 16)
        : null,
    ipAddress: event.ipAddress,
  } as QueryDeepPartialEntity<AuditLog>)
}
