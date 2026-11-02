import type { IncomingMessage, ServerResponse } from 'node:http'
import type { z } from 'zod'
import type { Principal } from '../types/principal'

type Handle = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void

export type McpToolContext = {
  handle: Handle
  authorization: string
  remoteAddress: string
  input: unknown
  timeoutMs?: number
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

/** Optional audit details. `recordToolAudit` copies only allowlisted keys. */
export type McpAuditDetails = {
  iwmsResource?: string
}

export function mcpAuditDetailFields(audit: McpAuditDetails | undefined): Record<string, string> {
  const resource = audit?.iwmsResource
  if (typeof resource !== 'string' || resource.length === 0) return {}
  return { iwmsResource: resource }
}

export type McpToolOutcome =
  | { kind: 'unauthorized' }
  | { kind: 'invalid'; detail: string }
  | { kind: 'denied'; principal: Principal | null; audit?: McpAuditDetails }
  | { kind: 'internal' }
  | { kind: 'failed'; body: unknown; principal: Principal; audit?: McpAuditDetails }
  | { kind: 'ok'; body: unknown; principal: Principal; audit?: McpAuditDetails }

export type McpTool = {
  name: string
  description: string
  /** Shown when `execute` throws. Not an audit row. */
  failureMessage: string
  inputSchema: z.ZodType
  execute: (ctx: McpToolContext) => Promise<McpToolOutcome>
}

export const CROSS_ORG_DENIED_TOOL_BODY = {
  type: '/problems/cross-org-denied',
  status: 403,
} as const
