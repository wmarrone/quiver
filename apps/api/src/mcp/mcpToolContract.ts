import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DataSource } from 'typeorm'
import { ACTIVE_ORG_UNAVAILABLE, ORG_NOT_MEMBER_READ_ONLY } from '@quiver/types'
import type { z, ZodError } from 'zod'
import type { AssistantLimiter } from '../services/assistant/assistantLimiter'
import type { AssistantConfirmTokenStore } from '../services/assistant/assistantConfirmToken'
import type { AssistantDeactivateTokenStore } from '../services/assistant/assistantDeactivateToken'
import type { AssistantGrantService } from '../services/assistant/AssistantGrantService'
import type { AssistantWriteIdempotencyStore } from '../services/assistant/assistantWriteIdempotency'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import type { Principal } from '../types/principal'

type Handle = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void

/**
 * Writes one `assistant.mcp` row on the outer `POST /mcp` request. The router
 * fills the grant fields and the home org; the tool passes only its own fields.
 */
export type McpToolAuditLog = (details: Record<string, string | number>) => Promise<void>

export type McpToolContext = {
  handle: Handle
  authorization: string
  remoteAddress: string
  input: unknown
  timeoutMs?: number
  /** Absent when the outer request has no audit writer. */
  audit?: McpToolAuditLog
  writeAllowed?: boolean
  /** The signed-in user. Write tools use it for the idempotency row. */
  homeUserId?: number
  /** Assistant grant. Deactivate binds the confirmation token to it. */
  grantId?: number
  writeIdempotency?: AssistantWriteIdempotencyStore
  deactivateTokens?: AssistantDeactivateTokenStore
  confirmTokens?: AssistantConfirmTokenStore
  dataSource?: DataSource
  platformSettings?: PlatformSettingsService
  grants?: AssistantGrantService
  oauthClientId?: string
  limiter?: AssistantLimiter
  /** Already resolved. 0 means no hourly cap. Negative refuses the attempt. */
  deactivateHourMax?: number
  writePerMinute?: number
  writePerDay?: number
  /**
   * Membership the router resolved for orgSlug. Null means orgSlug was omitted
   * (default) OR an operator is acting via `xOrgContext`.
   */
  actingOrgId: number | null
  /** Target org slug set ONLY when an operator acts in another org via `X-Org-Context` (R2). */
  xOrgContext?: string
  /** Source of the acting org (`default` | `chosen` | `operator`). */
  actingOrgSource?: ActingOrgSource
  /** Outer principal on the `POST /mcp` request (before any acting-org switch). */
  outerPrincipal?: Principal
  /**
   * Org id bound into idempotency and confirmation tokens.
   * `actingOrgId` or operator target org id when named, otherwise the default org id.
   */
  effectiveActingOrgId: number
  /**
   * `users.org_id` from the outer principal. `list_my_orgs` marks `isDefault`
   * from this id. The composed principal's org is the acting org, which is
   * the default only because this tool takes no orgSlug.
   */
  defaultOrgId?: number
}

/** Path after the method in an allowlisted route, such as `GET /api/org-profile`. */
export function bearerRoutePath(methodAndPath: string): string {
  const space = methodAndPath.indexOf(' ')
  return methodAndPath.slice(space + 1)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

/** Composed org is missing. No practice payload. */
export const INTERNAL_TOOL_BODY = {
  type: '/problems/internal-error',
  status: 500,
} as const

export type ActingOrgSource = 'default' | 'chosen' | 'operator'

/** Optional audit details. `recordToolAudit` copies only allowlisted keys. */
export type McpAuditDetails = {
  iwmsResource?: string
  adminResource?: string
  targetSlug?: string
  confirmKind?: string
  actingOrgSource?: ActingOrgSource
  kpiScopeKind?: string
  kpiNodeCount?: number
  kpiMonths?: number
}

export function mcpAuditDetailFields(
  audit: McpAuditDetails | undefined,
): Record<string, string | number> {
  const fields: Record<string, string | number> = {}
  const resource = audit?.iwmsResource
  if (typeof resource === 'string' && resource.length > 0) fields.iwmsResource = resource
  if (typeof audit?.adminResource === 'string' && audit.adminResource.length > 0) {
    fields.adminResource = audit.adminResource
  }
  if (typeof audit?.targetSlug === 'string' && audit.targetSlug.length > 0) {
    fields.targetSlug = audit.targetSlug
  }
  if (typeof audit?.confirmKind === 'string' && audit.confirmKind.length > 0) {
    fields.confirmKind = audit.confirmKind
  }
  if (
    audit?.actingOrgSource === 'default' ||
    audit?.actingOrgSource === 'chosen' ||
    audit?.actingOrgSource === 'operator'
  ) {
    fields.actingOrgSource = audit.actingOrgSource
  }
  if (typeof audit?.kpiScopeKind === 'string' && audit.kpiScopeKind.length > 0) {
    fields.kpiScopeKind = audit.kpiScopeKind
  }
  if (typeof audit?.kpiNodeCount === 'number') fields.kpiNodeCount = audit.kpiNodeCount
  if (typeof audit?.kpiMonths === 'number') fields.kpiMonths = audit.kpiMonths
  return fields
}

export type McpToolOutcome =
  | { kind: 'unauthorized' }
  | { kind: 'invalid'; detail: string }
  | {
      kind: 'denied'
      principal: Principal | null
      audit?: McpAuditDetails
      /** Revoked membership. The router keeps this type instead of cross-org-denied. */
      unavailable?: boolean
      /** Optional custom denial body (e.g. readable non-member or deactivated org context). */
      body?: Record<string, unknown>
    }
  | { kind: 'internal' }
  | { kind: 'failed'; body: unknown; principal: Principal; audit?: McpAuditDetails }
  | { kind: 'ok'; body: unknown; principal: Principal; audit?: McpAuditDetails }
  /** A self-audited tool's finished result. The router writes no row for it. */
  | { kind: 'result'; body: unknown; isError: boolean }
  /** Over a limit. The router returns JSON-RPC -32000 and writes no row. */
  | { kind: 'rate_limited' }

export type McpTool = {
  name: string
  description: string
  /** Shown when `execute` throws. Not an audit row. */
  failureMessage: string
  inputSchema: z.ZodType
  /** Router rejection for a failed schema. The tool does not run. */
  invalidArguments?: (error: ZodError, input: unknown) => string
  execute: (ctx: McpToolContext) => Promise<McpToolOutcome>
  /** `self`: the tool writes its own `assistant.mcp` rows and `recordToolAudit` skips it. */
  audit?: 'self'
  /** Hidden from `tools/list` and refused unless the live grant may write. */
  writes?: boolean
  /** Hidden from `tools/list` unless the caller is a Platform operator. */
  operatorOnly?: boolean
  /** The tool charges write buckets itself, after its own checks. */
  deferWriteCharge?: boolean
}

export const CROSS_ORG_DENIED_TOOL_BODY = {
  type: '/problems/cross-org-denied',
  status: 403,
} as const

export const ORG_NOT_MEMBER_READ_ONLY_DETAIL =
  "You can read this organization through your network, but you are not a member of it, so you can't act as it or change it. Use list_my_orgs to see the organizations you can act as."

export const ORG_NOT_MEMBER_RECORD_DETAIL =
  "This record is readable through your network, but it is not writable. You are not a member of its organization, so you can't change it. Use list_my_orgs to see the organizations you can act as."

export type OrgNotMemberReadOnlyToolBody = {
  type: typeof ORG_NOT_MEMBER_READ_ONLY
  status: 403
  detail: string
  slug: string
  readable: true
}

export function orgNotMemberReadOnlyToolBody(
  slug: string,
  detail: string,
): OrgNotMemberReadOnlyToolBody {
  return {
    type: ORG_NOT_MEMBER_READ_ONLY,
    status: 403,
    detail,
    slug,
    readable: true,
  }
}

/** Slug on a cross-org denial the route marked as network-readable. */
export function readableDenialSlug(body: unknown): string | null {
  if (!isRecord(body) || body.readable !== true || typeof body.slug !== 'string') return null
  if (body.slug.length === 0) return null
  return body.slug
}

export const ACTIVE_ORG_UNAVAILABLE_TOOL_BODY = {
  type: ACTIVE_ORG_UNAVAILABLE,
  status: 403,
} as const
