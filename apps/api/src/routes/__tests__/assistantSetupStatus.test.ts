import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryAssistantUnitOfWork } from '../../__tests__/support/memoryAssistantStore'
import { AssistantGrantService } from '../../services/assistant/AssistantGrantService'
import { AssistantOAuthTransactionService } from '../../services/assistant/AssistantOAuthTransactionService'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { createAssistantAuthRouter } from '../assistantAuth'
import { createAssistantGrantRouter } from '../assistantGrant'
import { connectPage } from '../assistantPages'

vi.mock('../../services/audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

vi.mock('../../services/auth/tokenExchange', async (importOriginal) => ({
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- vitest importOriginal typing
  ...(await importOriginal<typeof import('../../services/auth/tokenExchange')>()),
  exchangeAuthorizationCode: vi.fn(async () => ({
    idToken: 'id',
    accessToken: 'access',
    refreshToken: 'cog-refresh',
  })),
  refreshWithRefreshToken: vi.fn(),
  revokeRefreshToken: vi.fn(async () => undefined),
}))

class MapCipher {
  readonly plain = new Map<string, string>()
  async encrypt(purpose: string, subject: string, plaintext: string): Promise<string> {
    this.plain.set(`${purpose}|${subject}`, plaintext)
    return `v1:${purpose}|${subject}`
  }
  async decrypt(purpose: string, subject: string, ciphertext: string): Promise<string> {
    const value = this.plain.get(`${purpose}|${subject}`)
    if (ciphertext !== `v1:${purpose}|${subject}` || value == null) throw new Error('cipher')
    return value
  }
}

const CLIENT = 'assistant-client'
const ORIGIN = 'http://localhost:3000'
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback'
const CURSOR = 'https://www.cursor.com/agents/mcp/oauth/callback'

function harness(orgType: string | number = 1) {
  const uow = new MemoryAssistantUnitOfWork()
  const cipher = new MapCipher()
  const grants = new AssistantGrantService(uow, cipher, async () => undefined)
  const txs = new AssistantOAuthTransactionService(uow, grants, cipher, async () => undefined)
  const user = {
    id: 7,
    orgId: 3,
    email: 'ada@example.com',
    firstName: 'Ada',
    lastName: 'Lovelace',
    cognitoSub: 'sub-1',
    deactivatedAt: null,
    org: { type: orgType, deactivatedAt: null },
  }
  const dataSource = { getRepository: () => ({ findOne: async () => user }) }
  return { uow, grants, txs, dataSource }
}

function grantApp(env: ReturnType<typeof harness>) {
  const app = express()
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.principal = { homeUserId: 7, homeOrgId: 3 } as never
    req.audit = { log: async () => undefined } as never
    next()
  })
  app.use(
    '/api/me',
    createAssistantGrantRouter({
      dataSource: env.dataSource as never,
      grants: env.grants,
      platformSettings: { getAssistantMcp: async () => true } as never,
      oauthClientId: CLIENT,
    }),
  )
  return app
}

async function installGrant(env: ReturnType<typeof harness>, assistantHoldsToken: boolean) {
  const installed = await env.grants.installOn(env.uow.grants, {
    userId: 7,
    actorOrgId: 3,
    oauthClientId: CLIENT,
    cognitoUsername: 'ada',
    cognitoRefresh: 'existing',
    cognitoOriginJti: 'o',
  })
  if (assistantHoldsToken) await env.grants.claimOpaqueRefresh(installed.grant)
}

async function settingsCheckPage(env: ReturnType<typeof harness>): Promise<string> {
  const pending = await env.txs.insertSettings('settings-csrf')
  const app = express()
  app.use((req: Request, _res: Response, next: NextFunction) => {
    req.user = { id: 7, email: 'ada@example.com', cognitoSub: 'sub-1' } as never
    req.audit = { log: async () => undefined } as never
    next()
  })
  app.use(
    '/auth/assistant',
    createAssistantAuthRouter({
      dataSource: env.dataSource as never,
      transactions: env.txs,
      grants: env.grants,
      idVerifier: {
        verifyCognitoIdToken: async () => ({
          cognitoSub: 'sub-1',
          email: 'ada@example.com',
          claims: { nonce: pending.nonce },
        }),
      } as never,
      accessVerifier: {
        verify: async () => ({ sub: 'sub-1', username: 'ada', originJti: 'o1' }),
      } as never,
      credentials: { clientId: CLIENT, clientSecret: 'secret' },
      limiter: new MemoryAssistantLimiter(),
      sessionSecret: 'session-secret-session-secret-session',
      flagOn: async () => true,
    }),
  )
  const res = await request(app)
    .get('/auth/assistant/callback')
    .query({ code: 'c', state: pending.cognitoState })
  expect(res.status).toBe(200)
  return res.text
}

describe('assistant setup status', () => {
  beforeEach(() => {
    process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.example.com'
    process.env.API_PUBLIC_BASE_URL = ORIGIN
    process.env.SPA_BASE_URL = 'https://app.example.com'
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = '1'
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = `${CURSOR}|Grok Bot (Cursor),${CLAUDE}|Claude,https://other.example/cb|Other`
  })

  it('lists only allowlisted connectors, by kind, with the MCP URL', async () => {
    const body = (await request(grantApp(harness())).get('/api/me/assistant-grant')).body
    expect(body.mcpUrl).toBe(`${ORIGIN}/mcp`)
    expect(body.connectors).toEqual([
      { kind: 'grok_bot', name: 'Grok Bot (Cursor)' },
      { kind: 'claude', name: 'Claude' },
      { kind: 'other', name: 'Other' },
    ])
    expect(JSON.stringify(body)).not.toContain(CLAUDE)

    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ''
    const none = (await request(grantApp(harness())).get('/api/me/assistant-grant')).body
    expect(none.connectors).toEqual([])
  })

  it('hides scope changes when assistant access is off and when no grant exists', async () => {
    const env = harness()
    const off = express()
    off.use(express.json())
    off.use((req: Request, _res: Response, next: NextFunction) => {
      req.principal = { homeUserId: 7, homeOrgId: 3 } as never
      next()
    })
    off.use(
      '/api/me',
      createAssistantGrantRouter({
        dataSource: env.dataSource as never,
        grants: env.grants,
        platformSettings: { getAssistantMcp: async () => false } as never,
        oauthClientId: CLIENT,
      }),
    )
    const disabled = await request(off)
      .post('/api/me/assistant-grant/scope')
      .send({ level: 'read' })
    expect(disabled.status).toBe(404)
    expect(disabled.body.type).toBe('/problems/not-found')

    const open = express()
    open.use(express.json())
    open.use((req: Request, _res: Response, next: NextFunction) => {
      req.principal = { homeUserId: 7, homeOrgId: 3 } as never
      req.audit = { log: async () => undefined } as never
      next()
    })
    open.use(
      '/api/me',
      createAssistantGrantRouter({
        dataSource: env.dataSource as never,
        grants: env.grants,
        platformSettings: { getAssistantMcp: async () => true } as never,
        oauthClientId: CLIENT,
      }),
    )
    const missing = await request(open)
      .post('/api/me/assistant-grant/scope')
      .send({ level: 'read' })
    expect(missing.status).toBe(404)
    expect(missing.body.type).toBe('/problems/not-found')
  })

  it('downgrades a read-and-write grant and writes only before, after, and grantSlug', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'ada',
      cognitoRefresh: 'existing',
      cognitoOriginJti: 'o',
      scopeLevel: 'read_write',
    })
    const audits: Array<{ action: string; details: Record<string, unknown> }> = []
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.principal = { homeUserId: 7, homeOrgId: 3 } as never
      req.audit = {
        log: async (event: { action: string; details: Record<string, unknown> }) => {
          audits.push(event)
        },
      } as never
      next()
    })
    app.use(
      '/api/me',
      createAssistantGrantRouter({
        dataSource: env.dataSource as never,
        grants: env.grants,
        platformSettings: { getAssistantMcp: async () => true } as never,
        oauthClientId: CLIENT,
      }),
    )
    const bad = await request(app)
      .post('/api/me/assistant-grant/scope')
      .send({ level: 'read_write' })
    expect(bad.status).toBe(400)
    expect((await env.grants.findForUser(7, CLIENT))?.scopeLevel).toBe('read_write')
    const ok = await request(app).post('/api/me/assistant-grant/scope').send({ level: 'read' })
    expect(ok.status).toBe(204)
    expect((await env.grants.findForUser(7, CLIENT))?.scopeLevel).toBe('read')
    expect(audits).toHaveLength(1)
    expect(audits[0]).toMatchObject({
      action: 'assistant.scope_change',
      details: { before: 'read_write', after: 'read', grantSlug: installed.grant.slug },
    })
    expect(Object.keys(audits[0]!.details).sort()).toEqual(['after', 'before', 'grantSlug'])
    const again = await request(app).post('/api/me/assistant-grant/scope').send({ level: 'read' })
    expect(again.status).toBe(204)
    expect(audits).toHaveLength(1)
    const bearer = express()
    bearer.use(express.json())
    bearer.use((req: Request, _res: Response, next: NextFunction) => {
      req.principal = {
        homeUserId: 7,
        homeOrgId: 3,
        authn: { method: 'assistant_bearer' },
      } as never
      next()
    })
    bearer.use(
      '/api/me',
      createAssistantGrantRouter({
        dataSource: env.dataSource as never,
        grants: env.grants,
        platformSettings: { getAssistantMcp: async () => true } as never,
        oauthClientId: CLIENT,
      }),
    )
    const refused = await request(bearer)
      .post('/api/me/assistant-grant/scope')
      .send({ level: 'read' })
    expect(refused.status).toBe(401)
    expect((await env.grants.findForUser(7, CLIENT))?.scopeLevel).toBe('read')
  })

  it('tells a settings sign-in check apart from an assistant connection', async () => {
    const checked = harness()
    await installGrant(checked, false)
    expect((await request(grantApp(checked)).get('/api/me/assistant-grant')).body).toMatchObject({
      status: 'connected',
      connectedVia: 'settings',
    })

    const connected = harness()
    await installGrant(connected, true)
    expect((await request(grantApp(connected)).get('/api/me/assistant-grant')).body).toMatchObject({
      status: 'connected',
      connectedVia: 'assistant',
    })
  })

  it('reports that a platform-org user cannot connect', async () => {
    const body = (
      await request(grantApp(harness(PLATFORM_ORG_TYPE_CODE))).get('/api/me/assistant-grant')
    ).body
    expect(body.canConnect).toBe(false)
  })

  it('labels the settings path as a sign-in check, not a connection', async () => {
    const page = connectPage({ signedIn: true, csrfToken: 'csrf', spaLoginUrl: 'x' })
    expect(page).toContain('does not connect an assistant')
    expect(page).toContain('>Check sign-in</button>')

    const text = await settingsCheckPage(harness())
    expect(text).toContain('Sign-in works')
    expect(text).toContain('No assistant was connected')
    expect(text).toContain('>Finish</button>')
    expect(text).not.toContain('Allow assistant access')
  })

  it('warns before a sign-in check replaces an assistant, and not before it replaces a check', async () => {
    const connected = harness()
    await installGrant(connected, true)
    expect(await settingsCheckPage(connected)).toContain('disconnects the assistant')

    const checked = harness()
    await installGrant(checked, false)
    expect(await settingsCheckPage(checked)).not.toContain('disconnects the assistant')
  })
})
