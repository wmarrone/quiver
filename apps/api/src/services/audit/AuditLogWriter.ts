import { randomBytes } from 'node:crypto'
import type { DataSource, EntityManager, QueryDeepPartialEntity } from 'typeorm'
import type { Request } from 'express'
import {
  appendOnlyAuditLogGuards,
  getAppendOnlyAuditLogRepository,
} from '../../repositories/auditLogRepository'
import { AuditLog } from '../../entities/AuditLog'
import { composedConfirmedMeta, composedMcpCallId } from '../../mcp/composeRequest'
import type { Principal, PrincipalAuthn } from '../../types/principal'
import { clientIpFromRequest } from '../../util/request'

export type AuditLogEvent = {
  /**
   * Logical verb for the row. Identity actions use `user.create`, etc.; CDR uses the
   * reserved strings in [`cdrAuditActions.ts`](../audit/cdrAuditActions.ts).
   */
  action: string
  resourceType: string
  resourceId: number | null
  details?: Record<string, unknown> | null
  /** Override when the actor is not the session user (e.g. system / login failure). */
  actorUserId?: number | null
  actorOrgId?: number
  /** Guest workflow grant actor (INFRA-40). */
  actorGrantId?: number | null
  /**
   * Override the impersonation target for this row. Used by `IMPERSONATION_STARTED`
   * where the principal has not yet been swapped to the target.
   */
  actingAsUserId?: number | null
  /**
   * Override the effective org column for this row. Only for a row that records something that
   * happened in an org other than the caller's effective org, such as the server finalizing a
   * session the same user left open in another org. Without it the row takes the principal's org.
   */
  effectiveOrgId?: number
}

const SENSITIVE_KEY = /password|token|secret|^(.*_secret)$/i

function isSensitiveKey(key: string): boolean {
  if (SENSITIVE_KEY.test(key)) {
    return true
  }
  const lower = key.toLowerCase()
  if (
    lower === 'noah_guid' ||
    lower === 'noahguid' ||
    lower === 'merged_into_guid' ||
    lower === 'mergedintoguid' ||
    lower === 'action_id' ||
    lower === 'merge_survivor_guid' ||
    lower === 'mergesurvivorguid' ||
    lower === 'reference_ids_json' ||
    lower === 'referenceidsjson' ||
    lower === 'npi' ||
    lower === 'npi_number' ||
    lower === 'npinumber' ||
    lower === 'license_number' ||
    lower === 'licensenumber' ||
    lower === 'preview'
  ) {
    return true
  }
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

/**
 * `details.assistant` for a row written while an assistant token is the
 * principal. Null for a session. `mcpCallId` comes only from the composed
 * request marker, never from a header.
 */
export function assistantAuditAttribution(
  authn: PrincipalAuthn | undefined,
  request: object | undefined,
): Record<string, string> | null {
  if (authn?.method !== 'assistant_bearer') return null
  const mcpCallId = request != null ? composedMcpCallId(request) : null
  return {
    via: authn.via,
    grantSlug: authn.grantSlug,
    oauthClientId: authn.oauthClientId,
    ...(mcpCallId != null ? { mcpCallId } : {}),
  }
}

function requestIdForDetails(req: Request): string {
  const requestIdHeader = req.headers['x-request-id']
  return typeof requestIdHeader === 'string' && requestIdHeader.length > 0
    ? requestIdHeader
    : randomBytes(8).toString('hex')
}

/**
 * Build a `audit_log` row from an HTTP `Request` and logical event. Shared by
 * `AuditLogWriter.log` and `recordAuditEvent` (when `req.audit` is not available).
 */
export function buildAuditLogRowFromHttpRequest(
  req: Request,
  event: AuditLogEvent,
  principal?: Principal | null,
): QueryDeepPartialEntity<AuditLog> {
  const p = principal ?? req.principal
  const actorUserId =
    event.actorUserId !== undefined ? event.actorUserId : p != null ? p.homeUserId : null
  const actorOrgId = event.actorOrgId ?? p?.homeOrgId ?? p?.orgId
  if (actorOrgId == null) {
    throw new Error('AuditLogWriter: missing actor org id')
  }
  const actingAsUserId =
    event.actingAsUserId !== undefined ? event.actingAsUserId : (p?.actingAsUserId ?? null)
  const effectiveOrgCol =
    event.effectiveOrgId ?? (p != null ? (p.effectiveOrgId ?? p.orgId) : actorOrgId)
  const uaHeader = req.headers['user-agent']
  const userAgentCol =
    typeof uaHeader === 'string' && uaHeader.length > 0 ? uaHeader.slice(0, 512) : null
  const rawPath = req.originalUrl?.split('?')[0] ?? req.url?.split('?')[0] ?? ''
  const requestPathCol = rawPath.length > 0 ? rawPath.slice(0, 2048) : null
  const requestMethodCol = (req.method ?? 'GET').slice(0, 16)
  const requestId = requestIdForDetails(req)
  const baseDetails = redactDetails(event.details ?? undefined)
  delete baseDetails.effectiveOrgId
  delete baseDetails.userAgent
  delete baseDetails.requestPath
  delete baseDetails.requestMethod
  delete baseDetails.assistant
  delete baseDetails.confirmed
  delete baseDetails.stateFingerprint
  delete baseDetails.payloadHash
  const details: Record<string, unknown> = {
    ...baseDetails,
    requestId,
  }
  const assistant = assistantAuditAttribution(p?.authn, req)
  if (assistant != null) details.assistant = assistant
  const confirmedMeta = composedConfirmedMeta(req)
  if (confirmedMeta != null) {
    details.confirmed = true
    if (confirmedMeta.stateFingerprint != null) {
      details.stateFingerprint = confirmedMeta.stateFingerprint
    }
    details.payloadHash = confirmedMeta.payloadHash
  }
  const ipAddress = clientIpFromRequest(req)
  return {
    actorUserId,
    actorOrgId,
    actorGrantId: event.actorGrantId ?? null,
    effectiveOrgId: effectiveOrgCol,
    actingAsUserId,
    action: event.action,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details,
    userAgent: userAgentCol,
    requestPath: requestPathCol,
    requestMethod: requestMethodCol,
    ipAddress,
  } as QueryDeepPartialEntity<AuditLog>
}

/**
 * Inserts a row into `audit_log` via the append-only repository.
 */
export async function insertAppendOnlyAuditLogRow(
  dataSource: DataSource,
  row: QueryDeepPartialEntity<AuditLog>,
): Promise<void> {
  const repo = getAppendOnlyAuditLogRepository(dataSource)
  await repo.insert(row)
}

/** Same append-only insert, on the caller's transaction. */
export async function insertAuditLogRowTx(
  em: EntityManager,
  row: QueryDeepPartialEntity<AuditLog>,
): Promise<void> {
  const repo = em.getRepository(AuditLog).extend(appendOnlyAuditLogGuards)
  await repo.insert(row)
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
    const row = buildAuditLogRowFromHttpRequest(req, event, principal)
    await insertAppendOnlyAuditLogRow(this.dataSource, row)
  }
}

/**
 * For auth flows and jobs without a `Principal` (pre-login events).
 * Uses the same redaction, `requestId` in `details`, and append-only insert as
 * `AuditLogWriter.log`.
 */
export async function appendAuditEvent(
  dataSource: DataSource,
  event: {
    action: string
    actorUserId: number | null
    actorOrgId: number
    resourceType: string
    resourceId: number | null
    details: Record<string, unknown>
    ipAddress: string
    effectiveOrgId?: number | null
    userAgent?: string | null
    requestPath?: string | null
    requestMethod?: string | null
    actingAsUserId?: number | null
  },
  /** Pass the principal's `authn` whenever the caller can run inside a composed request. */
  assistant?: { authn: PrincipalAuthn | undefined; request: object },
): Promise<void> {
  const d = redactDetails({ ...event.details })
  delete d.effectiveOrgId
  delete d.userAgent
  delete d.requestPath
  delete d.requestMethod
  delete d.assistant
  delete d.confirmed
  delete d.stateFingerprint
  delete d.payloadHash
  const requestId =
    typeof d.requestId === 'string' && d.requestId.length > 0
      ? d.requestId
      : randomBytes(8).toString('hex')
  const details: Record<string, unknown> = { ...d, requestId }
  const attribution = assistantAuditAttribution(assistant?.authn, assistant?.request)
  if (attribution != null) details.assistant = attribution
  const confirmedMeta = assistant?.request != null ? composedConfirmedMeta(assistant.request) : null
  if (confirmedMeta != null) {
    details.confirmed = true
    if (confirmedMeta.stateFingerprint != null) {
      details.stateFingerprint = confirmedMeta.stateFingerprint
    }
    details.payloadHash = confirmedMeta.payloadHash
  }
  const row = {
    actorUserId: event.actorUserId,
    actorOrgId: event.actorOrgId,
    effectiveOrgId: event.effectiveOrgId ?? event.actorOrgId,
    actingAsUserId: event.actingAsUserId ?? null,
    action: event.action,
    resourceType: event.resourceType,
    resourceId: event.resourceId,
    details,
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
  } as QueryDeepPartialEntity<AuditLog>
  await insertAppendOnlyAuditLogRow(dataSource, row)
}
