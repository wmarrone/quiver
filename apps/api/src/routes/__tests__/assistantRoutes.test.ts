import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AssistantGrantService } from '../../services/assistant/AssistantGrantService'
import { AssistantOAuthTransactionService } from '../../services/assistant/AssistantOAuthTransactionService'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { MemoryAssistantUnitOfWork } from '../../services/assistant/memoryAssistantStore'
import { pkceS256Challenge } from '../../services/assistant/assistantCrypto'
import { createAssistantAuthRouter } from '../assistantAuth'
import { createAssistantMcpRouter } from '../assistantMcp'
import { createAssistantOauthRouter } from '../assistantOauthToken'

vi.mock('../../services/audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

vi.mock('../../services/auth/tokenExchange', () => ({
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
  const grants = new AssistantGrantService(
    uow,
    cipher,
    async (token) => {
      revoked.push(token)
    },
    async () => undefined,
  )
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
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = {
        log: async (event: AuditLogEvent) => {
          audits.push({ action: event.action, details: event.details ?? {} })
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
        handle: (_req, res) => {
          res.statusCode = 200
          res.end(
            JSON.stringify({
              id: 1,
              practices: [{ orgSlug: 'home', isSelf: true }],
              selfOrgSlug: 'home',
            }),
          )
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
    expect(audits[0]?.details).toMatchObject({ mcpTool: 'get_practice', grantSlug: 'grantslug' })
    expect(res.body.result.structuredContent.practice).toMatchObject({ id: 1 })
  })
})
