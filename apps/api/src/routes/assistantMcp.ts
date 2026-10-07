import { Router } from 'express'
import type { Request, Response } from 'express'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { getPracticeInputSchema } from '@quiver/types'
import { getApiPublicBaseUrl, getAssistantOauthRedirectAllowlist } from '../config/env'
import type { AssistantBearerAuthenticator } from '../middleware/assistantBearer'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from '../mcp/getPracticeTool'
import { clientIpFromRequest } from '../util/request'

export const MCP_PROTOCOL_VERSIONS = ['2025-03-26', '2025-06-18'] as const
export const MCP_LATEST_PROTOCOL = '2025-06-18'
export const MCP_MAX_BATCH = 10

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
}

function metadata(req: Request) {
  const origin = getApiPublicBaseUrl()
  const resource = `${origin}/mcp`
  return {
    resource,
    authorization_servers: [origin],
    scopes_supported: ['quiver/api.read', 'openid'],
    bearer_methods_supported: ['header'],
    resource_documentation: resource,
    authorization_endpoint: `${origin}/auth/assistant/authorize`,
    request_host: req.header('host') ?? '',
  }
}

function authorizationServer() {
  const origin = getApiPublicBaseUrl()
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/auth/assistant/authorize`,
    token_endpoint: `${origin}/assistant/oauth/token`,
    revocation_endpoint: `${origin}/assistant/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: ['openid', 'quiver/api.read'],
  }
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

function toolResult(id: string | number | null, body: unknown, isError: boolean) {
  return {
    jsonrpc: '2.0' as const,
    id,
    result: {
      content: [{ type: 'text', text: JSON.stringify(body) }],
      structuredContent: body,
      isError,
    },
  }
}

function requestId(message: { id?: string | number | null }): string | number | null {
  return message.id === undefined ? null : message.id
}

function isNotification(message: RpcRequest): boolean {
  return message.id === undefined
}

type RpcOutcome =
  | { kind: 'notification' }
  | { kind: 'unauthorized' }
  | { kind: 'reply'; body: Record<string, unknown> }

export function createAssistantDiscoveryRouter(deps: Pick<AssistantMcpDeps, 'flagOn'>): Router {
  const r = Router()
  const send = async (res: Response, body: unknown, enabled: () => Promise<boolean>) => {
    if (!(await enabled())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    res.json(body)
  }
  r.get('/oauth-protected-resource', (req, res) => {
    void send(res, metadata(req), deps.flagOn)
  })
  r.get('/oauth-protected-resource/mcp', (req, res) => {
    void send(res, metadata(req), deps.flagOn)
  })
  r.get('/oauth-authorization-server', (_req, res) => {
    void send(res, authorizationServer(), deps.flagOn)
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

async function handleRpc(
  deps: AssistantMcpDeps,
  req: Request,
  message: RpcRequest,
  inBatch: boolean,
): Promise<RpcOutcome> {
  if (isNotification(message)) return { kind: 'notification' }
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
    return {
      kind: 'reply',
      body: {
        jsonrpc: '2.0',
        id,
        result: {
          tools: [
            {
              name: 'get_practice',
              description: GET_PRACTICE_DESCRIPTION,
              inputSchema: z.toJSONSchema(getPracticeInputSchema),
            },
          ],
        },
      },
    }
  }
  if (message.method !== 'tools/call') {
    return { kind: 'reply', body: rpcError(id, -32601, 'Method not found') }
  }
  if (inBatch) {
    const userId = req.principal?.homeUserId
    const allowed = userId != null && (await deps.bearer.consumeUserMcp(userId))
    if (!allowed) {
      return { kind: 'reply', body: rpcError(id, -32603, 'Rate limit exceeded') }
    }
  }
  const params = message.params as { name?: string; arguments?: unknown } | undefined
  if (params?.name !== 'get_practice') {
    return { kind: 'reply', body: rpcError(id, -32602, 'Unknown tool') }
  }
  const authorization =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : ''
  const orgHeader = req.header('x-org-context')
  let outcome: Awaited<ReturnType<typeof executeGetPractice>>
  try {
    outcome = await executeGetPractice({
      handle: (innerReq, innerRes, next) => {
        deps.handle(innerReq, innerRes, next ?? (() => undefined))
      },
      authorization,
      remoteAddress: clientIpFromRequest(req),
      ...(orgHeader != null ? { xOrgContext: orgHeader } : {}),
      effectiveOrgSlug: req.principal?.effectiveOrgSlug ?? '',
      input: params.arguments ?? {},
    })
  } catch {
    return {
      kind: 'reply',
      body: toolResult(id, { error: 'The practice read did not finish.' }, true),
    }
  }
  if (outcome.status === 401) {
    return { kind: 'unauthorized' }
  }
  if (outcome.status === 400 || outcome.status === 404) {
    return { kind: 'reply', body: toolResult(id, { error: outcome.detail }, true) }
  }
  const grantId =
    req.principal?.authn?.method === 'assistant_bearer' ? req.principal.authn.grantId : 0
  await req.audit!.log(
    {
      action: 'assistant.mcp',
      resourceType: 'assistant_oauth_grant',
      resourceId: grantId,
      details: {
        authMethod: 'oauth_bearer_assistant',
        oauthClientId:
          req.principal?.authn?.method === 'assistant_bearer'
            ? req.principal.authn.oauthClientId
            : '',
        grantSlug:
          req.principal?.authn?.method === 'assistant_bearer' ? req.principal.authn.grantSlug : '',
        mcpTool: 'get_practice',
      },
    },
    req.principal,
  )
  return { kind: 'reply', body: toolResult(id, outcome.body, false) }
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
    const body: unknown = req.body
    if (Array.isArray(body)) {
      if (body.length === 0 || body.length > MCP_MAX_BATCH) {
        res.status(200).json(rpcError(null, -32600, 'Invalid Request'))
        return
      }
      const responses: Record<string, unknown>[] = []
      for (const entry of body) {
        const parsed = rpcRequestSchema.safeParse(entry)
        if (!parsed.success) {
          const id =
            entry != null && typeof entry === 'object' && 'id' in entry
              ? requestId(entry as { id?: string | number | null })
              : null
          responses.push(rpcError(id, -32600, 'Invalid Request'))
          continue
        }
        const result = await handleRpc(deps, req, parsed.data, true)
        if (result.kind === 'notification') continue
        if (result.kind === 'unauthorized') {
          wwwAuthenticate(res)
          sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
          return
        }
        responses.push(result.body)
      }
      if (responses.length === 0) {
        res.status(202).end()
        return
      }
      res.status(200).json(responses)
      return
    }
    const parsed = rpcRequestSchema.safeParse(body)
    if (!parsed.success) {
      const id =
        body != null && typeof body === 'object' && 'id' in body
          ? requestId(body as { id?: string | number | null })
          : null
      res.status(200).json(rpcError(id, -32600, 'Invalid Request'))
      return
    }
    if (isNotification(parsed.data)) {
      res.status(202).end()
      return
    }
    const result = await handleRpc(deps, req, parsed.data, false)
    if (result.kind === 'notification') {
      res.status(202).end()
      return
    }
    if (result.kind === 'unauthorized') {
      wwwAuthenticate(res)
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    res.status(200).json(result.body)
  })
  return r
}
