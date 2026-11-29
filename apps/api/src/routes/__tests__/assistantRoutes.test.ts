import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AssistantGrantService } from '../../services/assistant/AssistantGrantService'
import { AssistantOAuthTransactionService } from '../../services/assistant/AssistantOAuthTransactionService'
import {
  ASSISTANT_MCP_USER_PER_MINUTE,
  MemoryAssistantLimiter,
  assistantLimit,
  type AssistantLimiter,
} from '../../services/assistant/assistantLimiter'
import { MemoryAssistantUnitOfWork } from '../../__tests__/support/memoryAssistantStore'
import { pkceS256Challenge } from '../../services/assistant/assistantCrypto'
import { createAssistantAuthRouter } from '../assistantAuth'
import { createAssistantMcpRouter, MCP_PROTOCOL_VERSIONS } from '../assistantMcp'
import { createAssistantOauthRouter } from '../assistantOauthToken'

vi.mock('../../services/audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

vi.mock('../../services/auth/tokenExchange', async (importOriginal) => ({
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- vitest importOriginal typing
  ...(await importOriginal<typeof import('../../services/auth/tokenExchange')>()),
  exchangeAuthorizationCode: vi.fn(),
  refreshWithRefreshToken: vi.fn(async () => ({
    accessToken: 'access-1',
    refreshToken: 'cog-refresh',
    idToken: 'should-not-leak',
    expiresIn: 900,
  })),
  revokeRefreshToken: vi.fn(async () => undefined),
}))

import { appendAuditEvent, type AuditLogEvent } from '../../services/audit/AuditLogWriter'

class MapCipher {
  readonly plain = new Map<string, string>()
  async encrypt(purpose: string, subject: string, plaintext: string): Promise<string> {
    this.plain.set(`${purpose}|${subject}`, plaintext)
    return `v1:${purpose}|${subject}`
  }
  async decrypt(purpose: string, subject: string, ciphertext: string): Promise<string> {
    if (ciphertext !== `v1:${purpose}|${subject}`) throw new Error('cipher')
    const value = this.plain.get(`${purpose}|${subject}`)
    if (value == null) throw new Error('missing')
    return value
  }
}

const CLIENT = 'assistant-client'
const REDIRECT = 'https://connector.example/cb'

function world(orgType: number) {
  const uow = new MemoryAssistantUnitOfWork()
  const cipher = new MapCipher()
  const revoked: string[] = []
  const grants = new AssistantGrantService(uow, cipher, async (token) => {
    revoked.push(token)
  })
  const txs = new AssistantOAuthTransactionService(
    uow,
    grants,
    cipher,
    async (token) => {
      revoked.push(token)
    },
    () => new Date(),
    async () => 3,
  )
  const dataSource = {
    getRepository: () => ({
      findOne: async () => ({
        id: 7,
        orgId: 3,
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        org: { type: orgType, deactivatedAt: null },
      }),
    }),
  }
  return { uow, grants, txs, dataSource, revoked }
}

describe('assistant consent and token routes', () => {
  beforeEach(() => {
    vi.mocked(appendAuditEvent).mockClear()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = `${REDIRECT}|Example Connector`
  })

  afterEach(() => {
    delete process.env.ASSISTANT_OAUTH_REDIRECT_URIS
  })

  it('refuses a platform-org Approve and creates no grant', async () => {
    const env = world(PLATFORM_ORG_TYPE_CODE)
    const verifier = 'connector-verifier-0123456789abcd'
    const inserted = await env.txs.insertConnector({
      redirectUri: REDIRECT,
      connectorState: 'st',
      codeChallenge: pkceS256Challenge(verifier),
    })
    const bound = await env.txs.bindCallback({
      state: inserted.cognitoState,
      cognitoRefresh: 'cog-refresh',
      cognitoUsername: 'ada',
      cognitoOriginJti: 'origin-1',
      userId: 7,
      nonce: inserted.nonce,
    })
    if (bound == null) throw new Error('bind')
    const app = express()
    app.use(
      '/auth/assistant',
      createAssistantAuthRouter({
        dataSource: env.dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        idVerifier: {} as never,
        accessVerifier: {} as never,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: new MemoryAssistantLimiter(),
        sessionSecret: 'session-secret-session-secret-session',
        flagOn: async () => true,
      }),
    )
    const res = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', 'http://localhost:3000')
      .type('form')
      .send({ slug: bound.row.slug, csrf: bound.csrfToken, decision: 'approve' })
    expect(res.status).toBe(401)
    expect(res.text).toContain('Platform operators cannot connect')
    expect(env.uow.grants.rows.size).toBe(0)
    expect(env.revoked).toContain('cog-refresh')
    expect(appendAuditEvent).toHaveBeenCalledWith(
      env.dataSource,
      expect.objectContaining({
        action: 'LOGIN_FAILURE',
        details: { via: 'assistant_bearer', reason: 'operator_not_allowed' },
      }),
    )
  })

  it('returns unsupported_grant_type and accepts an unknown revoke', async () => {
    const env = world(1)
    const app = express()
    app.use(
      '/assistant/oauth',
      createAssistantOauthRouter({
        dataSource: env.dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: new MemoryAssistantLimiter(),
        flagOn: async () => true,
      }),
    )
    const token = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({ grant_type: 'client_credentials' })
    expect(token.status).toBe(400)
    expect(token.body).toEqual({ error: 'unsupported_grant_type' })
    const revoke = await request(app)
      .post('/assistant/oauth/revoke')
      .type('form')
      .send({ token: 'unknown' })
    expect(revoke.status).toBe(200)
    const off = express()
    off.use(
      '/assistant/oauth',
      createAssistantOauthRouter({
        dataSource: env.dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: new MemoryAssistantLimiter(),
        flagOn: async () => false,
      }),
    )
    expect(
      (
        await request(off)
          .post('/assistant/oauth/token')
          .type('form')
          .send({ grant_type: 'refresh_token' })
      ).status,
    ).toBe(404)
  })
})

describe('POST /mcp audit', () => {
  it('writes one assistant.mcp row when get_practice succeeds', async () => {
    const audits: Array<{
      action: string
      details: Record<string, unknown>
      orgId: number | null
    }> = []
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = {
        log: async (
          event: AuditLogEvent,
          principal?: { effectiveOrgId?: number; effectiveOrgSlug?: string } | null,
        ) => {
          audits.push({
            action: event.action,
            details: event.details ?? {},
            orgId: principal?.effectiveOrgId ?? null,
          })
        },
      } as never
      next()
    })
    app.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async (req: Request, _res: Response, next: NextFunction) => {
            req.principal = {
              homeUserId: 7,
              homeOrgId: 1,
              actingAsUserId: null,
              authn: {
                method: 'assistant_bearer',
                via: 'direct',
                grantId: 11,
                grantSlug: 'grantslug',
                oauthClientId: CLIENT,
              },
            } as never
            next()
          },
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: (req, res) => {
          ;(req as { principal?: { effectiveOrgId: number; effectiveOrgSlug: string } }).principal =
            {
              effectiveOrgId: 9,
              effectiveOrgSlug: 'composed',
            }
          const url = req.url ?? ''
          res.statusCode = 200
          if (url.startsWith('/api/locations') || url.startsWith('/api/operating-units')) {
            res.end('[]')
            return
          }
          res.end(JSON.stringify({ id: 1, name: 'Home' }))
        },
      }),
    )
    const res = await request(app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: {} },
      })
    expect(res.status).toBe(200)
    expect(audits.map((row) => row.action)).toEqual(['assistant.mcp'])
    expect(audits[0]?.details).toMatchObject({
      mcpTool: 'get_practice',
      grantSlug: 'grantslug',
      effectiveOrgSlug: 'composed',
    })
    expect(audits[0]?.details).not.toHaveProperty('result')
    expect(audits[0]?.orgId).toBe(9)
    expect(res.body.result.structuredContent.practice).toMatchObject({ name: 'Home' })
    expect(res.body.result.structuredContent.practice).not.toHaveProperty('id')
  })

  it('returns an internal error and writes no assistant.mcp row when the composed principal is missing', async () => {
    const audits: string[] = []
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = {
        log: async (event: AuditLogEvent) => {
          audits.push(event.action)
        },
      } as never
      req.principal = {
        homeUserId: 7,
        homeOrgId: 1,
        effectiveOrgId: 1,
        effectiveOrgSlug: 'home',
        authn: {
          method: 'assistant_bearer',
          via: 'direct',
          grantId: 11,
          grantSlug: 'grantslug',
          oauthClientId: CLIENT,
        },
      } as never
      next()
    })
    app.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async (_req: Request, _res: Response, next: NextFunction) => {
            next()
          },
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: (_req, res) => {
          res.statusCode = 200
          res.end(JSON.stringify({ id: 4, name: 'Hidden' }))
        },
      }),
    )
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: {} },
      })
    expect(res.status).toBe(200)
    expect(res.body.result.isError).toBe(true)
    expect(res.body.result.structuredContent).toEqual({
      type: '/problems/internal-error',
      status: 500,
    })
    expect(JSON.stringify(res.body)).not.toContain('Hidden')
    expect(audits).toEqual([])
  })

  it('returns isError and writes assistant.mcp when list_practices hits a feature-gate 403', async () => {
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = {
        log: async (event: AuditLogEvent) => {
          audits.push({ action: event.action, details: event.details ?? {} })
        },
      } as never
      req.principal = {
        homeUserId: 7,
        homeOrgId: 1,
        effectiveOrgId: 1,
        effectiveOrgSlug: 'home',
        authn: {
          method: 'assistant_bearer',
          via: 'direct',
          grantId: 11,
          grantSlug: 'grantslug',
          oauthClientId: CLIENT,
        },
      } as never
      next()
    })
    app.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async (_req: Request, _res: Response, next: NextFunction) => {
            next()
          },
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: (req, res) => {
          ;(req as { principal?: { effectiveOrgId: number; effectiveOrgSlug: string } }).principal =
            {
              effectiveOrgId: 4,
              effectiveOrgSlug: 'home',
            }
          res.statusCode = 403
          res.end(JSON.stringify({ type: '/problems/forbidden' }))
        },
      }),
    )
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_practices', arguments: {} },
      })
    expect(res.status).toBe(200)
    expect(res.body.result.isError).toBe(true)
    expect(res.body.result.structuredContent).toEqual({
      status: 403,
      problem: { type: '/problems/forbidden', status: 403 },
    })
    expect(audits).toEqual([
      {
        action: 'assistant.mcp',
        details: {
          authMethod: 'oauth_bearer_assistant',
          oauthClientId: CLIENT,
          grantSlug: 'grantslug',
          mcpTool: 'list_practices',
          effectiveOrgSlug: 'home',
          actingOrgSource: 'default',
          result: 'error',
        },
      },
    ])
  })

  it('returns isError and writes assistant.mcp when list_definitions hits a feature-gate 403', async () => {
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = {
        log: async (event: AuditLogEvent) => {
          audits.push({ action: event.action, details: event.details ?? {} })
        },
      } as never
      req.principal = {
        homeUserId: 7,
        homeOrgId: 1,
        effectiveOrgId: 1,
        effectiveOrgSlug: 'home',
        authn: {
          method: 'assistant_bearer',
          via: 'direct',
          grantId: 11,
          grantSlug: 'grantslug',
          oauthClientId: CLIENT,
        },
      } as never
      next()
    })
    app.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async (_req: Request, _res: Response, next: NextFunction) => {
            next()
          },
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: (req, res) => {
          ;(req as { principal?: { effectiveOrgId: number; effectiveOrgSlug: string } }).principal =
            {
              effectiveOrgId: 4,
              effectiveOrgSlug: 'home',
            }
          res.statusCode = 403
          res.end(JSON.stringify({ type: '/problems/forbidden' }))
        },
      }),
    )
    const res = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'list_definitions', arguments: {} },
      })
    expect(res.status).toBe(200)
    expect(res.body.result.isError).toBe(true)
    expect(res.body.result.structuredContent).toEqual({
      status: 403,
      problem: { type: '/problems/forbidden' },
    })
    expect(audits).toEqual([
      {
        action: 'assistant.mcp',
        details: {
          authMethod: 'oauth_bearer_assistant',
          oauthClientId: CLIENT,
          grantSlug: 'grantslug',
          mcpTool: 'list_definitions',
          effectiveOrgSlug: 'home',
          actingOrgSource: 'default',
          result: 'error',
        },
      },
    ])
  })

  function protocolApp(
    authenticate: (req: Request, res: Response, next: NextFunction) => unknown,
    limiter: AssistantLimiter = new MemoryAssistantLimiter(),
  ) {
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = { log: async () => undefined } as never
      next()
    })
    app.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: { authenticate } as never,
        limiter,
        handle: (req, res) => {
          ;(req as { principal?: { effectiveOrgId: number; effectiveOrgSlug: string } }).principal =
            {
              effectiveOrgId: 4,
              effectiveOrgSlug: 'home',
            }
          const url = req.url ?? ''
          res.statusCode = 200
          if (url.startsWith('/api/locations') || url.startsWith('/api/operating-units')) {
            res.end('[]')
            return
          }
          res.end(JSON.stringify({ id: 1, practices: [] }))
        },
      }),
    )
    return app
  }

  function acceptBearer(req: Request, res: Response, next: NextFunction) {
    const authorization = req.headers.authorization
    if (typeof authorization !== 'string' || !/^Bearer\s+\S+/i.test(authorization)) {
      res.status(401).setHeader('WWW-Authenticate', 'Bearer').json({ status: 401 })
      return
    }
    req.principal = {
      homeUserId: 7,
      homeOrgId: 1,
      actingAsUserId: null,
      effectiveOrgSlug: 'home',
      authn: {
        method: 'assistant_bearer',
        via: 'direct',
        grantId: 11,
        grantSlug: 'grantslug',
        oauthClientId: CLIENT,
      },
    } as never
    next()
  }

  it('requires a bearer on initialize and negotiates the protocol', async () => {
    const app = protocolApp(acceptBearer)
    const missing = await request(app)
      .post('/mcp')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      })
    expect(missing.status).toBe(401)
    expect(String(missing.headers['www-authenticate'])).toContain('Bearer')
    const init = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      })
    expect(init.status).toBe(200)
    expect(MCP_PROTOCOL_VERSIONS).toEqual(['2025-06-18'])
    expect(init.body.result.protocolVersion).toBe('2025-06-18')
    const latest = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'initialize',
        params: { protocolVersion: '1999-01-01' },
      })
    expect(latest.body.result.protocolVersion).toBe('2025-06-18')
  })

  it('returns 202 for notifications, 200 JSON-RPC errors, and tool isError', async () => {
    const app = protocolApp(acceptBearer)
    const note = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    expect(note.status).toBe(202)
    expect(note.text).toBe('')
    const invalid = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ id: 3, method: 'initialize' })
    expect(invalid.status).toBe(200)
    expect(invalid.body.error.code).toBe(-32600)
    const missingMethod = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 4, method: 'resources/list' })
    expect(missingMethod.status).toBe(200)
    expect(missingMethod.body.error.code).toBe(-32601)
    const badTool = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'other_tool' },
      })
    expect(badTool.status).toBe(200)
    expect(badTool.body.error.code).toBe(-32602)
    const badArgs = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: { practiceSlug: '!!!' } },
      })
    expect(badArgs.status).toBe(200)
    expect(badArgs.body.result.isError).toBe(true)
    const listed = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 7, method: 'tools/list' })
    expect(listed.status).toBe(200)
    expect(listed.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      'list_my_orgs',
      'get_my_account',
      'list_admin_records',
      'get_admin_record',
      'get_user_access',
      'list_feature_holders',
      'get_access_history',
      'get_practice',
      'list_practices',
      'list_definitions',
      'get_definition',
      'list_iwms_records',
      'get_iwms_record',
      'get_document_download_url',
      'preview_iwms_deactivation',
      'get_kpi_scope_tree',
      'get_kpi_history',
    ])
    const practiceTool = listed.body.result.tools.find(
      (tool: { name: string }) => tool.name === 'get_practice',
    ) as {
      description: string
      inputSchema: { properties?: { practiceSlug?: unknown; orgSlug?: unknown } }
    }
    expect(practiceTool.description).toContain('networks and stakeholders')
    expect(practiceTool.inputSchema.properties?.practiceSlug).toEqual(expect.any(Object))
    expect(practiceTool.inputSchema.properties?.orgSlug).toEqual(expect.any(Object))
    const practices = listed.body.result.tools.find(
      (tool: { name: string }) => tool.name === 'list_practices',
    ) as { inputSchema: { properties?: { practiceSlug?: unknown; orgSlug?: unknown } } }
    expect(practices.inputSchema.properties?.practiceSlug).toBeUndefined()
    expect(practices.inputSchema.properties?.orgSlug).toEqual(expect.any(Object))
  })

  it('includes operator-only tools in tools/list only for Platform operators', async () => {
    const acceptOperator =
      (allowWrite: boolean) => (req: Request, _res: Response, next: NextFunction) => {
        req.principal = {
          homeUserId: 99,
          homeOrgId: 1,
          homeOrgType: PLATFORM_ORG_TYPE_CODE,
          homeIsAdmin: true,
          orgId: 1,
          orgType: PLATFORM_ORG_TYPE_CODE,
          isAdmin: true,
          actingAsUserId: null,
          effectiveOrgSlug: 'platform',
          authn: {
            method: 'assistant_bearer',
            via: 'direct',
            grantId: 22,
            grantSlug: 'opgrant',
            oauthClientId: CLIENT,
            writeAllowed: allowWrite,
          },
        } as never
        next()
      }

    const opReadRes = await request(protocolApp(acceptOperator(false)))
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 70, method: 'tools/list' })
    expect(opReadRes.status).toBe(200)
    const opReadNames = (opReadRes.body.result.tools as Array<{ name: string }>).map((t) => t.name)
    expect(opReadNames).toContain('get_platform_status')
    expect(opReadNames).toContain('get_org_status')
    expect(opReadNames).toContain('get_security_events')
    expect(opReadNames).not.toContain('run_operator_action')

    const opWriteRes = await request(protocolApp(acceptOperator(true)))
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 71, method: 'tools/list' })
    expect(opWriteRes.status).toBe(200)
    const opWriteNames = (opWriteRes.body.result.tools as Array<{ name: string }>).map(
      (t) => t.name,
    )
    expect(opWriteNames).toContain('get_platform_status')
    expect(opWriteNames).toContain('get_org_status')
    expect(opWriteNames).toContain('get_security_events')
    expect(opWriteNames).toContain('run_operator_action')
  })

  it('supports a batch and answers GET with 405', async () => {
    const app = protocolApp(acceptBearer)
    const batch = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send([
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 8, method: 'tools/list' },
        { id: 9 },
      ])
    expect(batch.status).toBe(200)
    expect(batch.body).toHaveLength(2)
    expect(batch.body[0].result.tools[0].name).toBe('list_my_orgs')
    expect(batch.body[1].error.code).toBe(-32600)
    const onlyNote = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send([{ jsonrpc: '2.0', method: 'notifications/initialized' }])
    expect(onlyNote.status).toBe(202)
    const empty = await request(app).post('/mcp').set('Authorization', 'Bearer good').send([])
    expect(empty.status).toBe(200)
    expect(Array.isArray(empty.body)).toBe(false)
    expect(empty.body.error.code).toBe(-32600)
    const oversized = Array.from({ length: 11 }, (_, index) => ({
      jsonrpc: '2.0',
      id: index,
      method: 'tools/list',
    }))
    const capped = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send(oversized)
    expect(capped.status).toBe(200)
    expect(Array.isArray(capped.body)).toBe(false)
    expect(capped.body.error.code).toBe(-32600)
    let slots = 0
    const limited = protocolApp(acceptBearer, {
      allow: async () => {
        slots += 1
        return slots < 2
      },
    })
    const calls = await request(limited)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send([
        {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'get_practice', arguments: {} },
        },
        {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: { name: 'get_practice', arguments: {} },
        },
      ])
    expect(calls.status).toBe(200)
    expect(calls.body[0].result.isError).toBe(false)
    expect(calls.body[1].error.code).toBe(-32000)
    const foreign = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .set('Origin', 'https://evil.example')
      .send({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
    expect(foreign.status).toBe(403)
    expect(foreign.body.type).toBe('/problems/forbidden')
    const get = await request(app).get('/mcp')
    expect(get.status).toBe(405)
    expect(get.headers['allow']).toBe('POST')
  })

  it('returns no tool data when authenticate throws or leaves the principal unset', async () => {
    let handled = false
    const throwing = express()
    throwing.use(express.json())
    throwing.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: {
          authenticate: async () => {
            throw new Error('verifier down')
          },
        } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: (_req, res) => {
          handled = true
          res.statusCode = 200
          res.end(JSON.stringify({ practice: 'secret' }))
        },
      }),
    )
    const blown = await request(throwing)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: {} },
      })
    expect(blown.status).toBe(500)
    expect(blown.body.type).toBe('/problems/internal-error')
    expect(handled).toBe(false)
    expect(JSON.stringify(blown.body)).not.toContain('secret')

    const unset = protocolApp((_req, _res, next) => {
      next()
    })
    const empty = await request(unset)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
    expect(empty.status).toBe(500)
    expect(empty.body.result).toBeUndefined()
  })

  it('rejects a bare body, a junk batch, a flag-off router, a thrown compose, and a tools/call 401', async () => {
    const app = protocolApp(acceptBearer)
    const init = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
    expect(init.body.result.protocolVersion).toBe('2025-06-18')
    const bare = await request(app).post('/mcp').set('Authorization', 'Bearer good').send({})
    expect(bare.status).toBe(200)
    expect(bare.body.error.code).toBe(-32600)
    expect(bare.body.id).toBeNull()
    const batchJunk = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send([null, 'nope'])
    expect(batchJunk.status).toBe(200)
    expect(batchJunk.body[0].id).toBeNull()

    const off = express()
    off.use(express.json())
    off.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => false,
        bearer: { authenticate: acceptBearer } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: () => undefined,
      }),
    )
    expect((await request(off).get('/mcp')).status).toBe(404)
    expect(
      (await request(off).post('/mcp').send({ jsonrpc: '2.0', id: 1, method: 'initialize' }))
        .status,
    ).toBe(404)

    const thrownAudits: string[] = []
    const blowing = express()
    blowing.use(express.json())
    blowing.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = {
        log: async (event: { action: string }) => {
          thrownAudits.push(event.action)
        },
      } as never
      next()
    })
    blowing.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: { authenticate: acceptBearer } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: () => {
          throw new Error('compose down')
        },
      }),
    )
    const blew = await request(blowing)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: {} },
      })
    expect(blew.status).toBe(200)
    expect(blew.body.result.isError).toBe(true)
    expect(blew.body.result.structuredContent.error).toBe('The practice read did not finish.')
    const listBlew = await request(blowing)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_practices', arguments: {} },
      })
    expect(listBlew.body.result.structuredContent.error).toBe('The practice list did not finish.')
    const iwmsBlew = await request(blowing)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'list_iwms_records', arguments: { resource: 'contact' } },
      })
    expect(iwmsBlew.body.result.structuredContent.error).toBe('The IWMS list did not finish.')
    expect(iwmsBlew.body.result.content).toEqual([])
    expect(thrownAudits).not.toContain('assistant.mcp')

    const unauthorized = express()
    unauthorized.use(express.json())
    unauthorized.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = { log: async () => undefined } as never
      next()
    })
    unauthorized.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: { authenticate: acceptBearer } as never,
        limiter: new MemoryAssistantLimiter(),
        handle: (_req, res) => {
          res.statusCode = 401
          res.end(JSON.stringify({ status: 401 }))
        },
      }),
    )
    const one = await request(unauthorized)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: {} },
      })
    expect(one.status).toBe(401)
    expect(String(one.headers['www-authenticate'])).toContain('Bearer')
    const batched = await request(unauthorized)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send([
        {
          jsonrpc: '2.0',
          id: 4,
          method: 'tools/call',
          params: { name: 'get_practice', arguments: {} },
        },
      ])
    expect(batched.status).toBe(401)
  })

  it('rejects an outer org header before the user charge and throttles with -32000', async () => {
    const buckets: string[] = []
    const app = protocolApp(acceptBearer, {
      allow: async (bucket) => {
        buckets.push(bucket)
        return true
      },
    })
    const rejected = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .set('X-Org-Context', '')
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: { practiceSlug: 'home' } },
      })
    expect(rejected.status).toBe(400)
    expect(rejected.body).toEqual({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32600,
        message: 'X-Org-Context not supported on /mcp; use orgSlug or practiceSlug',
      },
    })
    expect(buckets).toEqual([])
    const blocked = protocolApp(acceptBearer, { allow: async () => false })
    const initialize = await request(blocked)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({ jsonrpc: '2.0', id: 1, method: 'initialize' })
    expect(initialize.status).toBe(429)
    expect(initialize.body.type).toBe('/problems/rate-limited')
    const known = await request(blocked)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: { practiceSlug: 'nope!' } },
      })
    expect(known.status).toBe(200)
    expect(known.body.error.code).toBe(-32000)
    const emptyBatch = await request(blocked)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send([])
    expect(emptyBatch.status).toBe(429)
    expect(emptyBatch.body.type).toBe('/problems/rate-limited')
    const list = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'list_practices', arguments: { practiceSlug: 'home' } },
      })
    expect(list.status).toBe(200)
    expect(list.body.result.isError).toBe(true)
    expect(list.body.result.structuredContent.error).toBe('list_practices only accepts orgSlug')
  })

  it('refuses the 301st KPI history call before composition', async () => {
    let composed = 0
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = { log: async () => undefined } as never
      next()
    })
    app.use(
      '/mcp',
      createAssistantMcpRouter({
        flagOn: async () => true,
        bearer: { authenticate: acceptBearer } as never,
        limiter: new MemoryAssistantLimiter(() => 1_700_000_000_000),
        handle: (req, res) => {
          composed += 1
          ;(req as { principal?: { effectiveOrgId: number; effectiveOrgSlug: string } }).principal =
            { effectiveOrgId: 4, effectiveOrgSlug: 'home' }
          res.statusCode = 200
          res.end(JSON.stringify({ months: [], scope: { values: {}, yoy: {} } }))
        },
      }),
    )
    const ceiling = assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE)
    for (let call = 1; call <= ceiling; call += 1) {
      const res = await request(app)
        .post('/mcp')
        .set('Authorization', 'Bearer good')
        .send({
          jsonrpc: '2.0',
          id: call,
          method: 'tools/call',
          params: { name: 'get_kpi_history', arguments: {} },
        })
      expect(res.status, JSON.stringify(res.body)).toBe(200)
      expect(res.body.error).toBeUndefined()
    }
    const blocked = await request(app)
      .post('/mcp')
      .set('Authorization', 'Bearer good')
      .send({
        jsonrpc: '2.0',
        id: ceiling + 1,
        method: 'tools/call',
        params: { name: 'get_kpi_history', arguments: {} },
      })
    expect(blocked.status).toBe(200)
    expect(blocked.body.error.code).toBe(-32000)
    expect(composed).toBe(ceiling)
  }, 120_000)
})
