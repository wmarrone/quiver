import { Router } from 'express'
import type { Request, Response } from 'express'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { getApiPublicBaseUrl, getAssistantOauthRedirectAllowlist } from '../config/env'
import type { AssistantBearerAuthenticator } from '../middleware/assistantBearer'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from '../mcp/getPracticeTool'
import { clientIpFromRequest } from '../util/request'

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

export function createAssistantMcpRouter(deps: AssistantMcpDeps): Router {
  const r = Router()
  r.post('/', async (req, res) => {
    if (!(await deps.flagOn())) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    if (!originAllowed(req)) {
      res.setHeader(
        'WWW-Authenticate',
        `Bearer resource_metadata="${getApiPublicBaseUrl()}/.well-known/oauth-protected-resource"`,
      )
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Origin rejected')
      return
    }
    const body = req.body as { jsonrpc?: string; id?: unknown; method?: string; params?: unknown }
    if (body?.method === 'initialize') {
      res.json({
        jsonrpc: '2.0',
        id: body.id ?? null,
        result: {
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'quiver-assistant', version: '1' },
        },
      })
      return
    }
    if (body?.method === 'tools/list') {
      res.json({
        jsonrpc: '2.0',
        id: body.id ?? null,
        result: {
          tools: [
            {
              name: 'get_practice',
              description: GET_PRACTICE_DESCRIPTION,
              inputSchema: {
                type: 'object',
                properties: { practiceSlug: { type: 'string' } },
                additionalProperties: false,
              },
            },
          ],
        },
      })
      return
    }
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        resolve()
      }
      res.once('finish', finish)
      res.once('close', finish)
      void deps.bearer
        .authenticate(
          req,
          res,
          () => {
            res.off('finish', finish)
            res.off('close', finish)
            finish()
          },
          { surface: 'mcp' },
        )
        .catch(() => finish())
    })
    if (res.headersSent) return
    if (body?.method !== 'tools/call') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: body?.id ?? null,
        error: { code: -32601, message: 'Method not found' },
      })
      return
    }
    const params = body.params as { name?: string; arguments?: unknown } | undefined
    if (params?.name !== 'get_practice') {
      res.status(400).json({
        jsonrpc: '2.0',
        id: body.id ?? null,
        error: { code: -32602, message: 'Unknown tool' },
      })
      return
    }
    const authorization =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : ''
    const orgHeader = req.header('x-org-context')
    const outcome = await executeGetPractice({
      handle: (innerReq, innerRes, next) => {
        deps.handle(innerReq, innerRes, next ?? (() => undefined))
      },
      authorization,
      remoteAddress: clientIpFromRequest(req),
      ...(orgHeader != null ? { xOrgContext: orgHeader } : {}),
      effectiveOrgSlug: req.principal?.effectiveOrgSlug ?? '',
      input: params.arguments ?? {},
    })
    if (outcome.status === 401) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (outcome.status === 400) {
      res.status(400).json({
        jsonrpc: '2.0',
        id: body.id ?? null,
        error: { code: -32602, message: outcome.detail },
      })
      return
    }
    if (outcome.status === 404) {
      res.status(404).json({
        jsonrpc: '2.0',
        id: body.id ?? null,
        error: { code: -32004, message: outcome.detail },
      })
      return
    }
    if (req.audit != null && req.principal != null) {
      const grantId =
        req.principal.authn?.method === 'assistant_bearer' ? req.principal.authn.grantId : 0
      await req.audit.log(
        {
          action: 'assistant.mcp',
          resourceType: 'assistant_oauth_grant',
          resourceId: grantId,
          details: {
            authMethod: 'oauth_bearer_assistant',
            oauthClientId:
              req.principal.authn?.method === 'assistant_bearer'
                ? req.principal.authn.oauthClientId
                : '',
            grantSlug:
              req.principal.authn?.method === 'assistant_bearer'
                ? req.principal.authn.grantSlug
                : '',
            mcpTool: 'get_practice',
          },
        },
        req.principal,
      )
    }
    res.json({
      jsonrpc: '2.0',
      id: body.id ?? null,
      result: {
        content: [{ type: 'text', text: JSON.stringify(outcome.body) }],
        structuredContent: outcome.body,
        isError: false,
      },
    })
  })
  return r
}
