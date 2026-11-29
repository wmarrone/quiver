import { Router } from 'express'
import type { Request, Response } from 'express'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { IsNull, type DataSource } from 'typeorm'
import { z } from 'zod'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { getApiPublicBaseUrl, getAssistantOauthRedirectAllowlist } from '../config/env'
import type { AssistantBearerAuthenticator } from '../middleware/assistantBearer'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  chargeMcpPost,
  chargeMcpWrite,
  resolvedCallMax,
  resolvedDeactivateHourMax,
  resolvedWriteMaxes,
} from '../mcp/mcpRateCharge'
import {
  assistantAuthorizationServerMetadata,
  assistantProtectedResourceMetadata,
} from '../mcp/assistantMcpMetadata'
import { mcpToolListEntry } from '../mcp/mcpToolList'
import { argumentRejectionDetail } from '../mcp/iwmsWriteCatalog'
import {
  isRecord,
  mcpAuditDetailFields,
  ORG_NOT_MEMBER_READ_ONLY_DETAIL,
  orgNotMemberReadOnlyToolBody,
  type ActingOrgSource,
  type McpAuditDetails,
  type McpToolContext,
} from '../mcp/mcpToolContract'
import { buildPrincipalForUser } from '../services/auth/buildPrincipalForUser'
import { isOperator } from '../services/authz/operatorAccess'
import { readableOpsScope } from '../services/operational/readableOpsScope'
import { toolResult } from '../mcp/mcpToolResult'
import {
  EXTRA_DEACTIVATE_BODY,
  assistantGrantId,
  deactivatePostDecision,
  toolAuditLog,
  writeAllowed,
  type DeactivatePostState,
} from '../mcp/mcpDeactivatePost'
import {
  ACTIVE_ORG_UNAVAILABLE_TOOL_BODY,
  CROSS_ORG_DENIED_TOOL_BODY,
  findMcpTool,
  INTERNAL_TOOL_BODY,
  MCP_TOOLS,
  type McpTool,
  type McpToolOutcome,
} from '../mcp/tools'
import { type AssistantLimiter } from '../services/assistant/assistantLimiter'
import type { AssistantConfirmTokenStore } from '../services/assistant/assistantConfirmToken'
import type { AssistantDeactivateTokenStore } from '../services/assistant/assistantDeactivateToken'
import type { AssistantGrantService } from '../services/assistant/AssistantGrantService'
import type { AssistantWriteIdempotencyStore } from '../services/assistant/assistantWriteIdempotency'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import type { Principal } from '../types/principal'
import { clientIpFromRequest } from '../util/request'

export const MCP_PROTOCOL_VERSIONS = ['2025-06-18'] as const
export const MCP_LATEST_PROTOCOL = '2025-06-18'
export const MCP_MAX_BATCH = 10

const ORG_HEADER_MESSAGE = 'X-Org-Context not supported on /mcp; use orgSlug or practiceSlug'
const RATE_LIMIT_MESSAGE = 'Rate limit exceeded'

const rpcId = z.union([z.string(), z.number(), z.null()])

const rpcRequestSchema = z
  .object({
    jsonrpc: z.literal('2.0'),
    method: z.string().min(1),
    id: rpcId.optional(),
    params: z.unknown().optional(),
  })
  .strict()

type RpcRequest = z.infer<typeof rpcRequestSchema>

export type AssistantMcpDeps = {
  handle: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void
  bearer: AssistantBearerAuthenticator
  flagOn: () => Promise<boolean>
  limiter: AssistantLimiter
  /** Absent means writes stay off in metadata. */
  writeOn?: () => Promise<boolean>
  /** Absent uses the production call default of 300, then the integration raise. */
  callUserPerMinute?: () => Promise<number | 'invalid'>
  writePerMinute?: () => Promise<number | 'invalid'>
  writePerDay?: () => Promise<number | 'invalid'>
  writeIdempotency?: AssistantWriteIdempotencyStore
  deactivateTokens?: AssistantDeactivateTokenStore
  confirmTokens?: AssistantConfirmTokenStore
  deactivatePerHour?: () => Promise<number | 'invalid'>
  dataSource?: DataSource
  platformSettings?: PlatformSettingsService
  grants?: AssistantGrantService
  oauthClientId?: string
}

function originAllowed(req: Request): boolean {
  const origin = req.header('origin')
  if (origin == null || origin.length === 0) return true
  return getAssistantOauthRedirectAllowlist().some((entry) => {
    try {
      return new URL(entry.uri).origin === origin
    } catch {
      return false
    }
  })
}

function wwwAuthenticate(res: Response): void {
  res.setHeader(
    'WWW-Authenticate',
    `Bearer resource_metadata="${getApiPublicBaseUrl()}/.well-known/oauth-protected-resource"`,
  )
}

function negotiateProtocol(requested: unknown): string {
  if (
    typeof requested === 'string' &&
    (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested
  }
  return MCP_LATEST_PROTOCOL
}

function rpcError(id: string | number | null, code: number, message: string) {
  return { jsonrpc: '2.0' as const, id, error: { code, message } }
}

function requestId(message: { id?: string | number | null }): string | number | null {
  return message.id === undefined ? null : message.id
}

function isNotification(message: RpcRequest): boolean {
  return message.id === undefined
}

type RpcOutcome = { kind: 'unauthorized' } | { kind: 'reply'; body: Record<string, unknown> }

type Prepared =
  | { kind: 'invalid'; id: string | number | null }
  | { kind: 'notification' }
  | { kind: 'message'; message: RpcRequest; tool: McpTool | null }

export function createAssistantDiscoveryRouter(
  deps: Pick<AssistantMcpDeps, 'flagOn' | 'writeOn'>,
): Router {
  const r = Router()
  const send = async (res: Response, body: unknown, enabled: () => Promise<boolean>) => {
    if (!(await enabled())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    res.json(body)
  }
  r.get('/oauth-protected-resource', (req, res) => {
    void assistantProtectedResourceMetadata(req, deps.writeOn).then((body) =>
      send(res, body, deps.flagOn),
    )
  })
  r.get('/oauth-protected-resource/mcp', (req, res) => {
    void assistantProtectedResourceMetadata(req, deps.writeOn).then((body) =>
      send(res, body, deps.flagOn),
    )
  })
  r.get('/oauth-authorization-server', (_req, res) => {
    void assistantAuthorizationServerMetadata(deps.writeOn).then((body) =>
      send(res, body, deps.flagOn),
    )
  })
  return r
}

async function authenticateOrStop(
  deps: AssistantMcpDeps,
  req: Request,
  res: Response,
): Promise<boolean> {
  let authenticated = false
  try {
    await deps.bearer.authenticate(
      req,
      res,
      () => {
        authenticated = true
      },
      { surface: 'mcp' },
    )
  } catch {
    if (!res.headersSent) {
      sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Assistant authentication failed')
    }
    return false
  }
  if (!authenticated || res.headersSent) return false
  if (req.principal == null || req.audit == null) {
    sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Assistant authentication failed')
    return false
  }
  return true
}

function knownTool(message: RpcRequest): McpTool | null {
  if (message.method !== 'tools/call') return null
  const params = message.params
  if (params == null || typeof params !== 'object') return null
  const name = (params as { name?: unknown }).name
  if (typeof name !== 'string') return null
  return findMcpTool(name) ?? null
}

function prepareEntry(entry: unknown): Prepared {
  const parsed = rpcRequestSchema.safeParse(entry)
  if (!parsed.success) {
    const id =
      entry != null && typeof entry === 'object' && 'id' in entry
        ? requestId(entry as { id?: string | number | null })
        : null
    return { kind: 'invalid', id }
  }
  if (isNotification(parsed.data)) return { kind: 'notification' }
  return { kind: 'message', message: parsed.data, tool: knownTool(parsed.data) }
}

function toolArguments(message: RpcRequest): unknown {
  const params = message.params
  if (params == null || typeof params !== 'object') return {}
  return (params as { arguments?: unknown }).arguments ?? {}
}

function auditablePrincipal(principal: Principal | null): principal is Principal {
  return principal != null && principal.effectiveOrgSlug.length > 0
}

async function recordToolAuditSafely(
  req: Request,
  toolName: string,
  principal: Principal,
  result?: 'error' | 'denied',
  audit?: McpAuditDetails,
): Promise<void> {
  try {
    await recordToolAudit(req, toolName, principal, result, audit)
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'assistant_mcp_audit_failed',
        tool: toolName,
        ...(result != null ? { result } : {}),
        error: err instanceof Error ? err.message : String(err),
      }),
    )
  }
}

async function recordToolAudit(
  req: Request,
  toolName: string,
  principal: Principal,
  result?: 'error' | 'denied',
  audit?: McpAuditDetails,
): Promise<void> {
  const authn = req.principal?.authn?.method === 'assistant_bearer' ? req.principal.authn : null
  await req.audit!.log(
    {
      action: 'assistant.mcp',
      resourceType: 'assistant_oauth_grant',
      resourceId: authn?.grantId ?? 0,
      details: {
        authMethod: 'oauth_bearer_assistant',
        oauthClientId: authn?.oauthClientId ?? '',
        grantSlug: authn?.grantSlug ?? '',
        mcpTool: toolName,
        effectiveOrgSlug: principal.effectiveOrgSlug,
        ...mcpAuditDetailFields(audit),
        ...(result != null ? { result } : {}),
      },
    },
    principal,
  )
}

type ActingCall = {
  principal: Principal | null
  source: ActingOrgSource
  actingOrgId: number | null
  /** Target org slug sent via server-side `X-Org-Context` when `source === 'operator'` (R2). */
  xOrgContext?: string
}

async function finishTool(
  req: Request,
  id: string | number | null,
  tool: McpTool,
  outcome: McpToolOutcome,
  acting: ActingCall,
): Promise<RpcOutcome> {
  const toolName = tool.name
  if (outcome.kind === 'unauthorized') return { kind: 'unauthorized' }
  if (outcome.kind === 'rate_limited') {
    return { kind: 'reply', body: rpcError(id, -32000, RATE_LIMIT_MESSAGE) }
  }
  if (outcome.kind === 'result') {
    return { kind: 'reply', body: toolResult(id, outcome.body, outcome.isError) }
  }
  if (outcome.kind === 'invalid') {
    return { kind: 'reply', body: toolResult(id, { error: outcome.detail }, true) }
  }
  const stamped = (audit?: McpAuditDetails): McpAuditDetails => ({
    ...audit,
    actingOrgSource: acting.source,
  })
  if (outcome.kind === 'denied') {
    const principal = auditablePrincipal(outcome.principal) ? outcome.principal : acting.principal
    if (auditablePrincipal(principal)) {
      await recordToolAuditSafely(req, toolName, principal, 'denied', stamped(outcome.audit))
    }
    const body =
      outcome.body ??
      (outcome.unavailable ? ACTIVE_ORG_UNAVAILABLE_TOOL_BODY : CROSS_ORG_DENIED_TOOL_BODY)
    return { kind: 'reply', body: toolResult(id, body, true) }
  }
  if (outcome.kind === 'internal' || tool.audit === 'self') {
    return { kind: 'reply', body: toolResult(id, INTERNAL_TOOL_BODY, true) }
  }
  if (outcome.kind === 'failed') {
    if (auditablePrincipal(outcome.principal)) {
      await recordToolAuditSafely(req, toolName, outcome.principal, 'error', stamped(outcome.audit))
    }
    return { kind: 'reply', body: toolResult(id, outcome.body, true) }
  }
  await recordToolAuditSafely(req, toolName, outcome.principal, undefined, stamped(outcome.audit))
  return { kind: 'reply', body: toolResult(id, outcome.body, false) }
}

function orgSlugFromParsed(data: unknown): string | undefined {
  if (!isRecord(data)) return undefined
  return typeof data.orgSlug === 'string' ? data.orgSlug : undefined
}

function rejectedArguments(tool: McpTool, error: z.ZodError, input: unknown): string {
  if (tool.invalidArguments != null) return tool.invalidArguments(error, input)
  return argumentRejectionDetail(error, 'The arguments were rejected.')
}

/** Org id for hashes and tokens. Missing means the call cannot run. */
function hashOrgId(acting: ActingCall, principal: Principal | null): number | null {
  const id =
    acting.actingOrgId ??
    (acting.source === 'operator' ? acting.principal?.effectiveOrgId : null) ??
    principal?.homeOrgId
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null
}

function toolExecuteContext(
  deps: AssistantMcpDeps,
  req: Request,
  tool: McpTool,
  args: unknown,
  authorization: string,
  caps: { hour: number; perMinute: number; perDay: number },
  acting: ActingCall,
  effectiveActingOrgId: number,
): McpToolContext {
  return {
    handle: (innerReq, innerRes, next) => {
      deps.handle(innerReq, innerRes, next ?? (() => undefined))
    },
    authorization,
    remoteAddress: clientIpFromRequest(req),
    input: args,
    writeAllowed: writeAllowed(req),
    homeUserId: req.principal?.homeUserId,
    grantId: assistantGrantId(req),
    limiter: deps.limiter,
    deactivateHourMax: caps.hour,
    writePerMinute: caps.perMinute,
    writePerDay: caps.perDay,
    actingOrgId: acting.actingOrgId,
    ...(acting.xOrgContext != null ? { xOrgContext: acting.xOrgContext } : {}),
    actingOrgSource: acting.source,
    ...(req.principal != null ? { outerPrincipal: req.principal } : {}),
    effectiveActingOrgId,
    ...(req.principal?.homeOrgId != null ? { defaultOrgId: req.principal.homeOrgId } : {}),
    ...(deps.writeIdempotency != null ? { writeIdempotency: deps.writeIdempotency } : {}),
    ...(deps.deactivateTokens != null ? { deactivateTokens: deps.deactivateTokens } : {}),
    ...(deps.confirmTokens != null ? { confirmTokens: deps.confirmTokens } : {}),
    ...(deps.dataSource != null ? { dataSource: deps.dataSource } : {}),
    ...(deps.platformSettings != null ? { platformSettings: deps.platformSettings } : {}),
    ...(deps.grants != null ? { grants: deps.grants } : {}),
    ...(deps.oauthClientId != null ? { oauthClientId: deps.oauthClientId } : {}),
    ...(tool.audit === 'self'
      ? { audit: toolAuditLog(req, acting.principal ?? undefined, acting.source) }
      : {}),
  }
}

type ActingResolution =
  | ActingCall
  | { denied: true; readableSlug?: string; deactivatedOrgContext?: true }

const DEACTIVATED_ORG_CONTEXT_TOOL_BODY = {
  type: PROBLEM_TYPES.crossOrgDenied,
  title: 'Invalid organization context',
  status: 403,
  detail: 'The requested organization does not exist or is inactive.',
} as const

/**
 * An active org the caller can read and cannot act as.
 * A missing or unreadable org returns null so the denial stays generic.
 */
async function readableNonMemberSlug(
  deps: AssistantMcpDeps,
  principal: Principal | null,
  orgSlug: string,
): Promise<string | null> {
  const db = deps.dataSource
  if (db == null || principal == null || !Number.isInteger(principal.effectiveOrgId)) return null
  const org = await db.getRepository(Org).findOne({
    where: { slug: orgSlug, deactivatedAt: IsNull() },
  })
  if (org == null || org.slug !== orgSlug) return null
  const scope = await readableOpsScope(db, principal)
  if (scope == null || !scope.scopeOrgIds.includes(org.id)) return null
  return org.slug
}

async function resolveActingCall(
  deps: AssistantMcpDeps,
  req: Request,
  orgSlug: string | undefined,
): Promise<ActingResolution> {
  const outer = req.principal ?? null
  if (orgSlug == null) {
    return { principal: outer, source: 'default', actingOrgId: null }
  }
  const userId = outer?.homeUserId
  if (deps.dataSource == null || userId == null) return { denied: true }

  // R2: Operator acting-org admission wins even when the operator also holds a membership in target org.
  if (outer != null && isOperator(outer)) {
    if (orgSlug === outer.homeOrgSlug) {
      return { principal: outer, source: 'default', actingOrgId: null }
    }
    const target = await deps.dataSource.getRepository(Org).findOne({
      where: { slug: orgSlug },
    })
    if (target == null) return { denied: true }
    if (target.deactivatedAt != null) {
      return { denied: true, deactivatedOrgContext: true }
    }
    return {
      principal: {
        ...outer,
        effectiveOrgId: target.id,
        effectiveOrgSlug: target.slug,
        effectiveOrgType: target.type,
      },
      source: 'operator',
      actingOrgId: null,
      xOrgContext: target.slug,
    }
  }

  const user = await deps.dataSource.getRepository(User).findOne({
    where: { id: userId },
    relations: ['org'],
  })
  if (user == null) return { denied: true }
  const built = await buildPrincipalForUser(deps.dataSource, user, {
    strict: true,
    orgSlug,
  })
  if (built.kind !== 'ok') {
    const readableSlug = await readableNonMemberSlug(deps, outer, orgSlug)
    return readableSlug == null ? { denied: true } : { denied: true, readableSlug }
  }
  return {
    principal: built.principal,
    source: 'chosen',
    actingOrgId: built.principal.orgId,
  }
}

async function handleMessage(
  deps: AssistantMcpDeps,
  req: Request,
  message: RpcRequest,
  tool: McpTool | null,
  caps: { hour: number; perMinute: number; perDay: number },
): Promise<RpcOutcome> {
  const id = requestId(message)
  if (message.method === 'initialize') {
    const params = message.params
    const requested =
      params != null && typeof params === 'object' && 'protocolVersion' in params
        ? (params as { protocolVersion?: unknown }).protocolVersion
        : undefined
    return {
      kind: 'reply',
      body: {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiateProtocol(requested),
          capabilities: { tools: {} },
          serverInfo: { name: 'quiver-assistant', version: '1' },
        },
      },
    }
  }
  if (message.method === 'tools/list') {
    const allowed = writeAllowed(req)
    const callerIsOperator = req.principal != null && isOperator(req.principal)
    const tools = MCP_TOOLS.filter(
      (tool) =>
        (tool.writes !== true || allowed) && (tool.operatorOnly !== true || callerIsOperator),
    )
      .map((tool) => mcpToolListEntry(tool))
      .filter((tool) => tool != null)
    return {
      kind: 'reply',
      body: {
        jsonrpc: '2.0',
        id,
        result: { tools },
      },
    }
  }
  if (message.method !== 'tools/call') {
    return { kind: 'reply', body: rpcError(id, -32601, 'Method not found') }
  }
  if (tool == null) {
    return { kind: 'reply', body: rpcError(id, -32602, 'Unknown tool') }
  }
  const authorization =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : ''
  const args = toolArguments(message)
  const parsed = tool.inputSchema.safeParse(args ?? {})
  const outer = req.principal ?? null
  const outerActing: ActingCall = { principal: outer, source: 'default', actingOrgId: null }
  if (!parsed.success) {
    return finishTool(
      req,
      id,
      tool,
      { kind: 'invalid', detail: rejectedArguments(tool, parsed.error, args) },
      outerActing,
    )
  }
  const resolved = await resolveActingCall(deps, req, orgSlugFromParsed(parsed.data))
  if ('denied' in resolved) {
    return finishTool(
      req,
      id,
      tool,
      {
        kind: 'denied',
        principal: outer,
        audit: { actingOrgSource: 'default' },
        ...(resolved.deactivatedOrgContext === true
          ? { body: { ...DEACTIVATED_ORG_CONTEXT_TOOL_BODY } }
          : resolved.readableSlug != null
            ? {
                body: orgNotMemberReadOnlyToolBody(
                  resolved.readableSlug,
                  ORG_NOT_MEMBER_READ_ONLY_DETAIL,
                ),
              }
            : {}),
      },
      outerActing,
    )
  }
  const effectiveActingOrgId = hashOrgId(resolved, outer)
  if (effectiveActingOrgId == null) {
    return finishTool(
      req,
      id,
      tool,
      { kind: 'denied', principal: outer, audit: { actingOrgSource: resolved.source } },
      resolved,
    )
  }
  let outcome: McpToolOutcome
  try {
    outcome = await tool.execute(
      toolExecuteContext(
        deps,
        req,
        tool,
        parsed.data,
        authorization,
        caps,
        resolved,
        effectiveActingOrgId,
      ),
    )
  } catch {
    return {
      kind: 'reply',
      body: toolResult(id, { error: tool.failureMessage }, true),
    }
  }
  return finishTool(req, id, tool, outcome, resolved)
}

function orgHeaderPresent(req: Request): boolean {
  return req.headers['x-org-context'] !== undefined
}

export function createAssistantMcpRouter(deps: AssistantMcpDeps): Router {
  const r = Router()
  r.get('/', async (_req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    res.setHeader('Allow', 'POST')
    res.status(405).end()
  })
  r.post('/', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (!originAllowed(req)) {
      sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Origin rejected')
      return
    }
    const ok = await authenticateOrStop(deps, req, res)
    if (!ok) return
    if (orgHeaderPresent(req)) {
      res.status(400).json(rpcError(null, -32600, ORG_HEADER_MESSAGE))
      return
    }
    const userId = req.principal?.homeUserId
    if (userId == null) {
      sendProblem(res, 500, PROBLEM_TYPES.internalError, 'Assistant authentication failed')
      return
    }
    const body: unknown = req.body
    const max = await resolvedCallMax(deps.callUserPerMinute)
    if (Array.isArray(body) && (body.length === 0 || body.length > MCP_MAX_BATCH)) {
      const granted = await chargeMcpPost(deps.limiter, userId, 0, max)
      if (granted === 0) {
        sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
        return
      }
      res.status(200).json(rpcError(null, -32600, 'Invalid Request'))
      return
    }
    const entries = Array.isArray(body) ? body : [body]
    const prepared = entries.map(prepareEntry)
    const knownIndexes = prepared.flatMap((entry, index) =>
      entry.kind === 'message' && entry.tool != null ? [index] : [],
    )
    const granted = await chargeMcpPost(deps.limiter, userId, knownIndexes.length, max)
    if (knownIndexes.length === 0 && granted === 0) {
      sendProblem(res, 429, PROBLEM_TYPES.rateLimited, 'Too many requests', 'Try again shortly.')
      return
    }
    const grantedKnown = new Set(knownIndexes.slice(0, granted))
    const writeMax = await resolvedWriteMaxes(deps.writePerMinute, deps.writePerDay)
    const hourMax = await resolvedDeactivateHourMax(deps.deactivatePerHour)
    const deactivateState: DeactivatePostState = { used: false }
    if (!Array.isArray(body) && prepared[0]?.kind === 'notification') {
      res.status(202).end()
      return
    }
    const responses: Record<string, unknown>[] = []
    for (let index = 0; index < prepared.length; index += 1) {
      const entry = prepared[index]!
      if (entry.kind === 'notification') continue
      if (entry.kind === 'invalid') {
        responses.push(rpcError(entry.id, -32600, 'Invalid Request'))
        continue
      }
      if (entry.tool != null && !grantedKnown.has(index)) {
        responses.push(rpcError(requestId(entry.message), -32000, RATE_LIMIT_MESSAGE))
        continue
      }
      const decision = deactivatePostDecision(deactivateState, entry.tool)
      if (decision === 'extra') {
        responses.push(toolResult(requestId(entry.message), EXTRA_DEACTIVATE_BODY, true))
        continue
      }
      if (decision === 'charge') {
        const allowed = await chargeMcpWrite(
          deps.limiter,
          userId,
          writeMax.perMinute,
          writeMax.perDay,
        )
        if (!allowed) {
          responses.push(rpcError(requestId(entry.message), -32000, RATE_LIMIT_MESSAGE))
          continue
        }
      }
      const result = await handleMessage(deps, req, entry.message, entry.tool, {
        hour: hourMax,
        perMinute: writeMax.perMinute,
        perDay: writeMax.perDay,
      })
      if (result.kind === 'unauthorized') {
        wwwAuthenticate(res)
        sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
        return
      }
      responses.push(result.body)
    }
    if (!Array.isArray(body)) {
      res.status(200).json(responses[0])
      return
    }
    if (responses.length === 0) {
      res.status(202).end()
      return
    }
    res.status(200).json(responses)
  })
  return r
}
