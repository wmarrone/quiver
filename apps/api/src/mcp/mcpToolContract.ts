import type { IncomingMessage, ServerResponse } from 'node:http'
import type { z } from 'zod'
import type { Principal } from '../types/principal'

type Handle = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void

export type McpToolContext = {
  handle: Handle
  authorization: string
  remoteAddress: string
  effectiveOrgSlug: string
  input: unknown
  timeoutMs?: number
}

export type McpToolOutcome =
  | { kind: 'unauthorized' }
  | { kind: 'invalid'; detail: string }
  | { kind: 'denied' }
  | { kind: 'ok'; body: unknown; principal: Principal | null }

export type McpTool = {
  name: string
  description: string
  inputSchema: z.ZodType
  execute: (ctx: McpToolContext) => Promise<McpToolOutcome>
}

export const CROSS_ORG_DENIED_TOOL_BODY = {
  type: '/problems/cross-org-denied',
  status: 403,
} as const
