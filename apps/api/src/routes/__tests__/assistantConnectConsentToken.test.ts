import express, { type NextFunction, type Request, type Response } from 'express'
import request from 'supertest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AssistantGrantService } from '../../services/assistant/AssistantGrantService'
import { AssistantOAuthTransactionService } from '../../services/assistant/AssistantOAuthTransactionService'
import { MemoryAssistantLimiter } from '../../services/assistant/assistantLimiter'
import { pkceS256Challenge, sha256Hex } from '../../services/assistant/assistantCrypto'
import { MemoryAssistantUnitOfWork } from '../../__tests__/support/memoryAssistantStore'
import { createAssistantAuthRouter, stripAssistantSetCookie } from '../assistantAuth'
import { PlaintextTooLargeError } from '../../services/crypto/EncryptedFieldService'
import { revokeRefreshToken } from '../../services/auth/tokenExchange'
import { createAssistantGrantRouter } from '../assistantGrant'
import { createAssistantOauthRouter } from '../assistantOauthToken'

vi.mock('../../services/audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn(async () => undefined),
}))

vi.mock('../../services/auth/tokenExchange', async (importOriginal) => ({
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- vitest importOriginal typing
  ...(await importOriginal<typeof import('../../services/auth/tokenExchange')>()),
  exchangeAuthorizationCode: vi.fn(),
  refreshWithRefreshToken: vi.fn(),
  revokeRefreshToken: vi.fn(async () => undefined),
}))

import {
  exchangeAuthorizationCode,
  refreshWithRefreshToken,
} from '../../services/auth/tokenExchange'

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
const ORIGIN = 'http://localhost:3000'

function harness(failRevoke = false) {
  const uow = new MemoryAssistantUnitOfWork()
  const cipher = new MapCipher()
  const grants = new AssistantGrantService(uow, cipher, async (token) => {
    if (failRevoke) throw new Error('cognito down')
    void token
  })
  const txs = new AssistantOAuthTransactionService(uow, grants, cipher, async (token) => {
    if (failRevoke) throw new Error('cognito down')
    void token
  })
  const dataSource = {
    getRepository: () => ({
      findOne: async () => ({
        id: 7,
        orgId: 3,
        email: 'ada@example.com',
        firstName: 'Ada',
        lastName: 'Lovelace',
        org: { type: 1, deactivatedAt: null },
      }),
    }),
  }
  return { uow, grants, txs, dataSource }
}

function withAudit(app: express.Express, user?: { id: number }): void {
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (user != null) req.user = user as never
    ;(req as Request & { sessionID?: string }).sessionID = 'sid-1'
    req.audit = { log: async () => undefined } as never
    next()
  })
}

describe('assistant connect, consent, and token routes', () => {
  beforeEach(() => {
    process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.example.com'
    process.env.API_PUBLIC_BASE_URL = ORIGIN
    process.env.SPA_BASE_URL = 'https://app.example.com'
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = `${REDIRECT}|Example Connector`
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = '1'
    vi.mocked(exchangeAuthorizationCode).mockReset()
    vi.mocked(refreshWithRefreshToken).mockReset()
    vi.mocked(revokeRefreshToken).mockReset()
    vi.mocked(revokeRefreshToken).mockResolvedValue(undefined)
  })

  it('sends an unsigned visitor to sign in, and a Settings denial back to the SPA', async () => {
    const env = harness()
    const app = express()
    withAudit(app, { id: 7 })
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
    const signedOut = express()
    withAudit(signedOut)
    signedOut.use(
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
    expect((await request(signedOut).get('/auth/assistant/connect')).text).toContain('Sign in')
    expect(
      (
        await request(signedOut)
          .post('/auth/assistant/connect')
          .set('Origin', 'http://localhost:3000')
          .type('form')
          .send({})
      ).status,
    ).toBe(401)
    const page = await request(app).get('/auth/assistant/connect')
    const csrf = page.text.match(/name="csrf" value="([^"]+)"/)?.[1]
    expect(csrf).toEqual(expect.any(String))
    expect(
      (
        await request(app)
          .post('/auth/assistant/connect')
          .set('Origin', 'https://evil.example')
          .type('form')
          .send({ csrf })
      ).status,
    ).toBe(400)
    expect(
      (
        await request(app)
          .post('/auth/assistant/connect')
          .set('Origin', ORIGIN)
          .type('form')
          .send({ csrf: 'nope' })
      ).status,
    ).toBe(400)
    const started = await request(app)
      .post('/auth/assistant/connect')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ csrf })
    expect(started.status).toBe(302)
    expect(started.headers.location).toContain('/oauth2/authorize')

    const badAuth = await request(app)
      .get('/auth/assistant/authorize')
      .query({ response_type: 'token' })
    expect(badAuth.status).toBe(400)
    const verifier = 'connector-verifier-0123456789abcd'
    const authorized = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(verifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'st',
      })
    expect(authorized.status).toBe(302)
    const missing = await request(app).get('/auth/assistant/callback')
    expect(missing.status).toBe(400)
    vi.mocked(exchangeAuthorizationCode).mockRejectedValueOnce(new Error('down'))
    const state = new URL(authorized.headers.location as string).searchParams.get('state')
    const failed = await request(app).get('/auth/assistant/callback').query({ code: 'c', state })
    expect(failed.status).toBe(502)

    const inserted = await env.txs.insertConnector({
      redirectUri: REDIRECT,
      connectorState: 'deny-me',
      codeChallenge: pkceS256Challenge(verifier),
    })
    const bound = await env.txs.bindCallback({
      state: inserted.cognitoState,
      cognitoRefresh: 'cog',
      cognitoUsername: 'ada',
      cognitoOriginJti: 'o1',
      userId: 7,
      nonce: inserted.nonce,
    })
    if (bound == null) throw new Error('bind')
    const denied = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ slug: bound.row.slug, csrf: bound.csrfToken, decision: 'deny' })
    expect(denied.status).toBe(302)
    expect(denied.headers.location).toContain('error=access_denied')
    expect(
      (
        await request(app)
          .post('/auth/assistant/consent')
          .set('Origin', ORIGIN)
          .type('form')
          .send({ slug: 'missing', csrf: 'x', decision: 'approve' })
      ).status,
    ).toBe(400)
    const unbound = await env.txs.insertSettings('settings-csrf')
    const noUser = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ slug: unbound.row.slug, csrf: 'settings-csrf', decision: 'approve' })
    expect(noUser.status).toBe(400)
    const settingsBound = await env.txs.bindCallback({
      state: unbound.cognitoState,
      cognitoRefresh: 'settings-cog',
      cognitoUsername: 'ada',
      cognitoOriginJti: null,
      userId: 7,
      nonce: unbound.nonce,
    })
    if (settingsBound == null) throw new Error('settings bind')
    const settingsDeny = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({
        slug: settingsBound.row.slug,
        csrf: settingsBound.csrfToken,
        decision: 'deny',
      })
    expect(settingsDeny.status).toBe(302)
    expect(settingsDeny.headers.location).toContain('/settings/assistant')

    const again = await env.txs.insertSettings('approve-csrf')
    const againBound = await env.txs.bindCallback({
      state: again.cognitoState,
      cognitoRefresh: 'approve-cog',
      cognitoUsername: 'ada',
      cognitoOriginJti: null,
      userId: 7,
      nonce: again.nonce,
    })
    if (againBound == null) throw new Error('again')
    const approved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ slug: againBound.row.slug, csrf: againBound.csrfToken, decision: 'approve' })
    expect(approved.status).toBe(302)
    expect(approved.headers.location).toContain('/settings/assistant')
  })

  it('accepts a same-origin connect form and still rejects a cross-site post', async () => {
    const env = harness()
    const app = express()
    withAudit(app, { id: 7 })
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
    const page = await request(app).get('/auth/assistant/connect')
    const csrf = page.text.match(/name="csrf" value="([^"]+)"/)?.[1]
    expect(page.text).toContain('<style>')
    expect(page.text).toContain('Assistant Connector')
    expect(page.text).toContain('Arrow Audiology')
    expect(page.text).toContain('viewBox="0 0 24 24"')
    expect(csrf).toEqual(expect.any(String))

    const started = await request(app)
      .post('/auth/assistant/connect')
      .set('Sec-Fetch-Site', 'same-origin')
      .type('form')
      .send({ csrf })
    expect(started.status).toBe(302)
    expect(started.headers.location).toContain('/oauth2/authorize')

    const badToken = await request(app)
      .post('/auth/assistant/connect')
      .set('Sec-Fetch-Site', 'same-origin')
      .type('form')
      .send({ csrf: 'nope' })
    expect(badToken.status).toBe(400)
    expect(badToken.body).toMatchObject({ title: 'Request rejected' })

    for (const site of ['same-site', 'cross-site']) {
      const rejected = await request(app)
        .post('/auth/assistant/connect')
        .set('Sec-Fetch-Site', site)
        .set('Origin', ORIGIN)
        .type('form')
        .send({ csrf })
      expect(rejected.status).toBe(400)
      expect(rejected.body).toMatchObject({ title: 'Cross-site request rejected' })
    }

    const inserted = await env.txs.insertSettings('same-origin-csrf')
    const bound = await env.txs.bindCallback({
      state: inserted.cognitoState,
      cognitoRefresh: 'same-origin-cog',
      cognitoUsername: 'ada',
      cognitoOriginJti: null,
      userId: 7,
      nonce: inserted.nonce,
    })
    if (bound == null) throw new Error('bind')
    const consent = await request(app)
      .post('/auth/assistant/consent')
      .set('Sec-Fetch-Site', 'same-origin')
      .type('form')
      .send({ slug: bound.row.slug, csrf: bound.csrfToken, decision: 'deny' })
    expect(consent.status).toBe(302)
    expect(consent.headers.location).toContain('/settings/assistant')
  })

  it('leaves the existing grant active when Cognito will not revoke it, and limits authorize', async () => {
    const env = harness(true)
    await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'ada',
      cognitoRefresh: 'old-cog',
      cognitoOriginJti: 'o',
    })
    const inserted = await env.txs.insertSettings('csrf-1')
    const bound = await env.txs.bindCallback({
      state: inserted.cognitoState,
      cognitoRefresh: 'new-cog',
      cognitoUsername: 'ada',
      cognitoOriginJti: null,
      userId: 7,
      nonce: inserted.nonce,
    })
    if (bound == null) throw new Error('bind')
    const app = express()
    withAudit(app, { id: 7 })
    app.use(
      '/auth/assistant',
      createAssistantAuthRouter({
        dataSource: env.dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        idVerifier: {} as never,
        accessVerifier: {} as never,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: { allow: async () => false },
        sessionSecret: 'session-secret-session-secret-session',
        flagOn: async () => true,
      }),
    )
    expect((await request(app).get('/auth/assistant/authorize')).status).toBe(429)
    const open = express()
    withAudit(open, { id: 7 })
    open.use(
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
    const failed = await request(open)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ slug: bound.row.slug, csrf: bound.csrfToken, decision: 'approve' })
    expect(failed.status).toBe(502)
    expect(failed.text).toContain('could not end your previous assistant connection')
    expect(failed.text).toContain('Wait a few minutes, then start again.')
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('active')
  })

  it('rotates a refresh, revokes the previous token, and reports a missing grant as none', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'ada',
      cognitoRefresh: 'cog',
      cognitoOriginJti: 'origin-1',
    })
    const opaque = await env.grants.claimOpaqueRefresh(installed.grant)
    if (opaque == null) throw new Error('opaque')
    vi.mocked(refreshWithRefreshToken).mockResolvedValue({
      idToken: 'id',
      accessToken: 'access',
      refreshToken: 'cog',
    })
    const app = express()
    withAudit(app)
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
    const refreshed = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: opaque })
    expect(refreshed.status).toBe(200)
    expect(refreshed.body.access_token).toBe('access')
    const previous = opaque
    const storedGrant = env.uow.grants.rows.get(installed.grant.id)
    if (storedGrant == null) throw new Error('stored grant')
    const ciphertext = storedGrant.cognitoRefreshCiphertext
    storedGrant.cognitoRefreshCiphertext = null
    const missingRefresh = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: refreshed.body.refresh_token })
    expect(missingRefresh.status).toBe(400)
    storedGrant.cognitoRefreshCiphertext = ciphertext
    const unknown = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: 'missing' })
    expect(unknown.status).toBe(400)
    vi.mocked(refreshWithRefreshToken).mockRejectedValueOnce(new Error('mint down'))
    const current = refreshed.body.refresh_token as string
    const mintFailed = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: current })
    expect(mintFailed.status).toBe(400)
    const reuse = await request(app)
      .post('/assistant/oauth/revoke')
      .type('form')
      .send({ token: previous })
    expect(reuse.status).toBe(200)
    const empty = await request(app).post('/assistant/oauth/revoke').type('form').send({})
    expect(empty.status).toBe(200)
    const revoked = await request(app)
      .post('/assistant/oauth/revoke')
      .type('form')
      .send({ token: current })
    expect(revoked.status).toBe(200)
    expect((await env.grants.findForUser(7, CLIENT))?.status).toBe('revoked')

    const stored = env.uow.grants.rows.get(installed.grant.id)
    if (stored == null) throw new Error('stored')
    stored.status = 'revoked'
    stored.connectorRefreshHash = 'still-there'
    const classified = await env.grants.classifyPresented('ignored')
    void classified
    stored.connectorRefreshHash = sha256Hex('legacy-revoked')
    const legacy = await request(app)
      .post('/assistant/oauth/revoke')
      .type('form')
      .send({ token: 'legacy-revoked' })
    expect(legacy.status).toBe(200)

    const limited = express()
    withAudit(limited)
    limited.use(
      '/assistant/oauth',
      createAssistantOauthRouter({
        dataSource: env.dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: { allow: async () => false },
        flagOn: async () => true,
      }),
    )
    expect(
      (await request(limited).post('/assistant/oauth/token').type('form').send({})).status,
    ).toBe(429)
    expect(
      (await request(limited).post('/assistant/oauth/revoke').type('form').send({ token: 'x' }))
        .status,
    ).toBe(429)

    const grantApp = express()
    grantApp.use((req: Request, _res: Response, next: NextFunction) => {
      req.principal = { homeUserId: 7, homeOrgId: 3 } as never
      req.audit = { log: async () => undefined } as never
      next()
    })
    const router = (flag: boolean) =>
      createAssistantGrantRouter({
        dataSource: env.dataSource as never,
        grants: env.grants,
        platformSettings: { getAssistantMcp: async () => flag } as never,
        oauthClientId: CLIENT,
      })
    grantApp.use('/api/me', router(true))
    const status = await request(grantApp).get('/api/me/assistant-grant')
    expect(status.body.status).toBe('revoked')
    const noneApp = express()
    noneApp.use((req: Request, _res: Response, next: NextFunction) => {
      req.principal = { homeUserId: 8, homeOrgId: 3 } as never
      req.audit = { log: async () => undefined } as never
      next()
    })
    noneApp.use('/api/me', router(true))
    expect((await request(noneApp).get('/api/me/assistant-grant')).body).toEqual({
      enabled: true,
      status: 'none',
      slug: null,
      connectedAt: null,
      connectedVia: null,
      canConnect: true,
      mcpUrl: `${ORIGIN}/mcp`,
      connectors: [{ kind: 'other', name: 'Example Connector' }],
      accessLevel: null,
    })
    const gone = await request(grantApp).post('/api/me/assistant-grant/disconnect')
    expect(gone.status).toBe(204)
    const off = express()
    off.use('/api/me', router(false))
    expect((await request(off).get('/api/me/assistant-grant')).body).toEqual({ enabled: false })
    expect((await request(off).post('/api/me/assistant-grant/disconnect')).status).toBe(404)
    const anon = express()
    anon.use((req: Request, _res: Response, next: NextFunction) => {
      req.audit = { log: async () => undefined } as never
      next()
    })
    anon.use('/api/me', router(true))
    expect((await request(anon).get('/api/me/assistant-grant')).status).toBe(401)
    expect((await request(anon).post('/api/me/assistant-grant/disconnect')).status).toBe(401)
  })

  it('hides revoke when the flag is off and refuses a code whose grant cannot mint', async () => {
    const env = harness()
    const installed = await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'ada',
      cognitoRefresh: 'cog',
      cognitoOriginJti: 'origin-2',
    })
    const opaque = await env.grants.claimOpaqueRefresh(installed.grant)
    if (opaque == null) throw new Error('opaque')
    const off = express()
    withAudit(off)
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
      (await request(off).post('/assistant/oauth/revoke').type('form').send({ token: opaque }))
        .status,
    ).toBe(404)
    const noOrg = express()
    withAudit(noOrg)
    noOrg.use(
      '/assistant/oauth',
      createAssistantOauthRouter({
        dataSource: { getRepository: () => ({ findOne: async () => null }) } as never,
        transactions: env.txs,
        grants: env.grants,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: new MemoryAssistantLimiter(),
        flagOn: async () => true,
      }),
    )
    vi.mocked(refreshWithRefreshToken).mockResolvedValue({
      idToken: 'id',
      accessToken: 'access-2',
      refreshToken: 'cog-2',
    })
    const rotated = await request(noOrg).post('/assistant/oauth/token').type('form').send({
      grant_type: 'refresh_token',
      refresh_token: opaque,
    })
    expect(rotated.status).toBe(200)
    const verifier = 'verifier-0123456789abcdef'
    const pending = await env.txs.insertConnector({
      redirectUri: REDIRECT,
      connectorState: 'code-edge',
      codeChallenge: pkceS256Challenge(verifier),
    })
    const bound = await env.txs.bindCallback({
      state: pending.cognitoState,
      cognitoRefresh: 'pending-cog',
      cognitoUsername: 'ada',
      cognitoOriginJti: 'o',
      userId: 7,
      nonce: pending.nonce,
    })
    if (bound == null) throw new Error('bind')
    const approved = await env.txs.approve(
      {
        slug: bound.row.slug,
        csrfToken: bound.csrfToken,
        userId: 7,
        actorOrgId: 3,
        oauthClientId: CLIENT,
      },
      { record: async () => undefined },
    )
    if (
      approved === 'csrf' ||
      approved === 'missing' ||
      approved === 'expired' ||
      approved.code == null
    ) {
      throw new Error('approve')
    }
    const realFind = env.grants.findForUser.bind(env.grants)
    let finds = 0
    const spy = vi.spyOn(env.grants, 'findForUser').mockImplementation(async (userId, clientId) => {
      finds += 1
      const row = await realFind(userId, clientId)
      return finds > 1 ? null : row
    })
    const inactive = await request(noOrg).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code: approved.code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    expect(inactive.status).toBe(400)
    spy.mockRestore()
    vi.mocked(refreshWithRefreshToken).mockRejectedValueOnce(new Error('mint down'))
    const pending2 = await env.txs.insertConnector({
      redirectUri: REDIRECT,
      connectorState: 'code-mint',
      codeChallenge: pkceS256Challenge(verifier),
    })
    const bound2 = await env.txs.bindCallback({
      state: pending2.cognitoState,
      cognitoRefresh: 'pending-cog-2',
      cognitoUsername: 'ada',
      cognitoOriginJti: 'o',
      userId: 7,
      nonce: pending2.nonce,
    })
    if (bound2 == null) throw new Error('bind2')
    const approved2 = await env.txs.approve(
      {
        slug: bound2.row.slug,
        csrfToken: bound2.csrfToken,
        userId: 7,
        actorOrgId: 3,
        oauthClientId: CLIENT,
      },
      { record: async () => undefined },
    )
    if (
      approved2 === 'csrf' ||
      approved2 === 'missing' ||
      approved2 === 'expired' ||
      approved2.code == null
    ) {
      throw new Error('approve2')
    }
    const minted = await request(noOrg).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code: approved2.code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    expect(minted.status).toBe(400)
  })

  it('refuses a platform Connect, a bad callback token, and a consent error that is not a revoke failure', async () => {
    const setHeader = vi.fn()
    const appendHeader = vi.fn()
    const headerRes = { setHeader, appendHeader } as unknown as Response
    stripAssistantSetCookie({} as Request, headerRes, () => undefined)
    headerRes.setHeader('Set-Cookie', 'a=1')
    headerRes.appendHeader('Set-Cookie', 'b=2')
    headerRes.setHeader('X-Test', '1')
    headerRes.appendHeader('X-Test', '2')
    expect(setHeader).toHaveBeenCalledTimes(1)
    expect(appendHeader).toHaveBeenCalledTimes(1)

    const lookup = {
      email: 'ada@example.com',
      idp: null as { providerType: string; cognitoIdpName: string | null } | null,
      bySub: 'user' as 'user' | 'missing' | 'deactivated' | 'platform',
      byId: 'user' as 'user' | 'platform',
    }
    const userRow = () => ({
      id: 7,
      orgId: 3,
      email: lookup.email,
      firstName: 'Ada',
      lastName: 'Lovelace',
      cognitoSub: 'sub-1',
      deactivatedAt: lookup.bySub === 'deactivated' ? new Date() : null,
      org: {
        type:
          lookup.byId === 'platform' || lookup.bySub === 'platform' ? PLATFORM_ORG_TYPE_CODE : 1,
        deactivatedAt: null,
      },
    })
    const dataSource = {
      getRepository: () => ({
        findOne: async (opts?: { where?: Record<string, unknown> }) => {
          const where = opts?.where ?? {}
          if ('domain' in where) return lookup.idp
          if ('cognitoSub' in where) return lookup.bySub === 'missing' ? null : userRow()
          return userRow()
        },
      }),
    }
    const env = harness()
    const actor = { id: 7, email: 'ada@example.com', cognitoSub: 'sub-1' }
    let sessionValue: string | number = 'sid-1'
    let nonce = 'nonce'
    let idThrows = false
    let accessThrows = false
    const app = express()
    app.use(express.json())
    app.use((req: Request, _res: Response, next: NextFunction) => {
      req.user = { ...actor } as never
      ;(req as Request & { sessionID?: string }).sessionID = sessionValue as string
      req.audit = { log: async () => undefined } as never
      next()
    })
    app.use(
      '/auth/assistant',
      createAssistantAuthRouter({
        dataSource: dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        idVerifier: {
          verifyCognitoIdToken: async () => {
            if (idThrows) throw new Error('bad id')
            return { cognitoSub: 'sub-1', email: 'ada@example.com', claims: { nonce } }
          },
        } as never,
        accessVerifier: {
          verify: async () => {
            if (accessThrows) throw new Error('bad access')
            return { sub: 'sub-1', username: 'ada', originJti: 'o1' }
          },
        } as never,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: new MemoryAssistantLimiter(),
        sessionSecret: 'session-secret-session-secret-session',
        flagOn: async () => true,
      }),
    )
    app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).send(err instanceof Error ? err.message : 'error')
    })
    const off = express()
    withAudit(off, { id: 7 })
    off.use(
      '/auth/assistant',
      createAssistantAuthRouter({
        dataSource: dataSource as never,
        transactions: env.txs,
        grants: env.grants,
        idVerifier: {} as never,
        accessVerifier: {} as never,
        credentials: { clientId: CLIENT, clientSecret: 'secret' },
        limiter: new MemoryAssistantLimiter(),
        sessionSecret: 'session-secret-session-secret-session',
        flagOn: async () => false,
      }),
    )
    expect((await request(off).get('/auth/assistant/connect')).status).toBe(404)
    expect((await request(off).post('/auth/assistant/connect').type('form').send({})).status).toBe(
      404,
    )
    expect((await request(off).get('/auth/assistant/authorize')).status).toBe(404)
    expect((await request(off).get('/auth/assistant/callback')).status).toBe(404)
    expect((await request(off).post('/auth/assistant/consent').type('form').send({})).status).toBe(
      404,
    )

    sessionValue = 5
    expect((await request(app).get('/auth/assistant/connect')).status).toBe(200)
    sessionValue = 'sid-1'
    const page = await request(app).get('/auth/assistant/connect')
    const csrf = page.text.match(/name="csrf" value="([^"]+)"/)?.[1]
    expect(csrf).toEqual(expect.any(String))
    expect(
      (await request(app).post('/auth/assistant/connect').set('Origin', ORIGIN).send({ csrf: 1 }))
        .status,
    ).toBe(400)
    lookup.byId = 'platform'
    expect(
      (
        await request(app)
          .post('/auth/assistant/connect')
          .set('Origin', ORIGIN)
          .unset('User-Agent')
          .type('form')
          .send({ csrf })
      ).status,
    ).toBe(401)
    lookup.byId = 'user'
    lookup.idp = { providerType: 'oidc', cognitoIdpName: 'Okta' }
    lookup.email = 'ada@idp.example'
    actor.email = 'ada@idp.example'
    const started = await request(app)
      .post('/auth/assistant/connect')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ csrf })
    expect(started.status).toBe(302)
    expect(started.headers.location).toContain('identity_provider=Okta')
    lookup.email = ''
    const noEmail = await request(app)
      .post('/auth/assistant/connect')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ csrf })
    expect(noEmail.status).toBe(302)
    expect(noEmail.headers.location).not.toContain('identity_provider')
    lookup.email = 'ada@example.com'
    const authorized = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge('verifier-0123456789abcdef'),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'idp',
      })
    expect(authorized.headers.location).toContain('identity_provider=Okta')
    lookup.idp = { providerType: 'cognito_native', cognitoIdpName: 'Ignored' }
    actor.email = 'ada@native.example'
    const native = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge('verifier-0123456789abcdef'),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'native',
      })
    expect(native.headers.location).not.toContain('identity_provider')
    actor.email = 'no-at'
    const bare = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge('verifier-0123456789abcdef'),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'bare',
      })
    expect(bare.status).toBe(302)
    actor.email = 'ada@example.com'
    lookup.idp = null

    const pending = await env.txs.insertSettings('settings-edge')
    nonce = pending.nonce
    vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
      idToken: 'id',
      accessToken: 'access',
      refreshToken: 'cog-refresh',
    })
    vi.mocked(revokeRefreshToken).mockRejectedValueOnce(new Error('revoke down'))
    idThrows = true
    const rejected = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(rejected.status).toBe(401)
    idThrows = false
    vi.mocked(exchangeAuthorizationCode).mockResolvedValueOnce({
      idToken: 'id',
      accessToken: 'access',
      refreshToken: '',
    })
    accessThrows = true
    const emptyRefresh = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(emptyRefresh.status).toBe(401)
    accessThrows = false
    vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
      idToken: 'id',
      accessToken: 'access',
      refreshToken: 'cog-refresh',
    })
    nonce = 'wrong-nonce'
    const badNonce = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(badNonce.status).toBe(401)
    nonce = pending.nonce
    lookup.bySub = 'missing'
    const missingUser = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(missingUser.status).toBe(401)
    lookup.bySub = 'deactivated'
    const deactivated = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(deactivated.status).toBe(401)
    lookup.bySub = 'user'
    actor.cognitoSub = 'someone-else'
    const mismatch = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(mismatch.status).toBe(401)
    actor.cognitoSub = 'sub-1'
    lookup.bySub = 'platform'
    const operator = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(operator.status).toBe(401)
    lookup.bySub = 'user'
    const txRow = env.uow.txs.rows.get(pending.row.id)
    if (txRow == null) throw new Error('tx')
    const originalExpiry = txRow.expiresAt
    txRow.expiresAt = new Date(0)
    const expiredBind = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(expiredBind.status).toBe(400)
    txRow.expiresAt = originalExpiry
    const bindSpy = vi
      .spyOn(env.txs, 'bindCallback')
      .mockRejectedValueOnce(new PlaintextTooLargeError(9, 8))
      .mockRejectedValueOnce(new Error('store down'))
    const tooLarge = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(tooLarge.status).toBe(502)
    const stored = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(stored.status).toBe(500)
    bindSpy.mockRestore()
    const settingsPage = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: pending.cognitoState })
    expect(settingsPage.status).toBe(200)
    expect(settingsPage.text).toContain('Sign-in works')
    expect(settingsPage.text).not.toContain('Allow assistant access')
    const badDeny = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ slug: pending.row.slug, csrf: 'nope', decision: 'deny' })
    expect(badDeny.status).toBe(400)

    await env.grants.installOn(env.uow.grants, {
      userId: 7,
      actorOrgId: 3,
      oauthClientId: CLIENT,
      cognitoUsername: 'ada',
      cognitoRefresh: 'already',
      cognitoOriginJti: 'o',
    })
    const connector = await env.txs.insertConnector({
      redirectUri: REDIRECT,
      connectorState: 'replace-me',
      codeChallenge: pkceS256Challenge('verifier-0123456789abcdef'),
    })
    nonce = connector.nonce
    const replacing = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: connector.cognitoState })
    expect(replacing.status).toBe(200)
    expect(replacing.text).toContain('replaces the assistant')
    const revokeSpy = vi
      .spyOn(env.grants, 'revokePreviousCognito')
      .mockRejectedValueOnce(new Error('not the typed revoke error'))
    const blewUp = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', ORIGIN)
      .type('form')
      .send({
        slug: connector.row.slug,
        csrf: replacing.text.match(/name="csrf" value="([^"]+)"/)?.[1],
        decision: 'approve',
      })
    expect(blewUp.status).toBe(500)
    revokeSpy.mockRestore()
  })

  it('shows an unticked write box only when write was requested and the switch is on', async () => {
    async function consentHtml(options: {
      requestedWrite: boolean
      tokenWrite: boolean
      writeOn: boolean
    }): Promise<string> {
      const env = harness()
      let nonce = ''
      const app = express()
      withAudit(app, { id: 7 })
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
              claims: { nonce },
            }),
          } as never,
          accessVerifier: {
            verify: async () => ({
              sub: 'sub-1',
              username: 'ada',
              originJti: 'o1',
              write: options.tokenWrite,
            }),
          } as never,
          credentials: { clientId: CLIENT, clientSecret: 'secret' },
          limiter: new MemoryAssistantLimiter(),
          sessionSecret: 'session-secret-session-secret-session',
          flagOn: async () => true,
          writeOn: async () => options.writeOn,
        }),
      )
      const inserted = await env.txs.insertConnector({
        redirectUri: REDIRECT,
        connectorState: 'consent-write',
        codeChallenge: pkceS256Challenge('verifier-0123456789abcdef'),
        requestedWrite: options.requestedWrite,
      })
      nonce = inserted.nonce
      vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
        idToken: 'id',
        accessToken: 'access',
        refreshToken: 'cog-refresh',
      })
      const page = await request(app)
        .get('/auth/assistant/callback')
        .query({ code: 'c', state: inserted.cognitoState })
      expect(page.status).toBe(200)
      return page.text
    }

    const offered = await consentHtml({ requestedWrite: true, tokenWrite: true, writeOn: true })
    expect(offered).toContain(
      'is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions, and to make changes, as you, in any organization you belong to.',
    )
    expect(offered).toContain('<input type="checkbox" name="write" value="1">')
    expect(offered).not.toMatch(/name="write"[^>]*checked/)

    const switchedOff = await consentHtml({
      requestedWrite: true,
      tokenWrite: true,
      writeOn: false,
    })
    expect(switchedOff).not.toContain('name="write"')
    expect(switchedOff).not.toContain('Let the assistant make changes')
    expect(switchedOff).toContain(
      'is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions as you, in any organization you belong to.',
    )

    const notRequested = await consentHtml({
      requestedWrite: false,
      tokenWrite: true,
      writeOn: true,
    })
    expect(notRequested).not.toContain('name="write"')
    expect(notRequested).not.toContain('Let the assistant make changes')
    expect(notRequested).toContain(
      'is asking to read practice, location, and operating-unit data, financial and operational KPI totals, and metric definitions as you, in any organization you belong to.',
    )
  })
})
