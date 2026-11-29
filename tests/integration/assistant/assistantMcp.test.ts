import { randomBytes } from 'node:crypto'
import request from 'supertest'
import type { Express } from 'express'
import { SignJWT, type KeyLike } from 'jose'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  generateSlug,
  NONCLINICAL_SCOPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { RateLimitHit } from '../../../apps/api/src/entities/RateLimitHit'
import { AssistantOauthGrant } from '../../../apps/api/src/entities/AssistantOauthGrant'
import { AssistantOauthTransaction } from '../../../apps/api/src/entities/AssistantOauthTransaction'
import { ExpressSession } from '../../../apps/api/src/entities/ExpressSession'
import { Org } from '../../../apps/api/src/entities/Org'
import { User } from '../../../apps/api/src/entities/User'
import { UserOrgMembership } from '../../../apps/api/src/entities/UserOrgMembership'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { buildCognitoIssuerIdToken } from '../../../apps/api/src/services/cognito/tokenVerifier'
import { pkceS256Challenge } from '../../../apps/api/src/services/assistant/assistantCrypto'
import {
  AssistantGrantService,
  silentAssistantAudit,
} from '../../../apps/api/src/services/assistant/AssistantGrantService'
import {
  ASSISTANT_MCP_USER_PER_MINUTE,
  assistantLimit,
  TypeOrmAssistantLimiter,
} from '../../../apps/api/src/services/assistant/assistantLimiter'
import { TypeOrmAssistantUnitOfWork } from '../../../apps/api/src/services/assistant/typeormAssistantStore'
import {
  createIntegrationApp,
  INTEGRATION_ASSISTANT_CLIENT_ID,
} from '../helpers/createIntegrationApp'
import {
  ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS,
  holdAssistantSettings,
  type AssistantSettingsHold,
} from '../helpers/assistantSettings'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { loginWithMockJwtCallback } from '../helpers/sessionLogin'
import { seedAuthDomain, seedOrg, seedRelationship, seedUser } from '../seed'
import { describeDb } from '../setup'

/** MCP results omit internal numeric id and orgId. Other cookie fields stay. */
function withoutInternalIds(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutInternalIds)
  if (value == null || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'id' || key === 'orgId') continue
    out[key] = withoutInternalIds(child)
  }
  return out
}

function asMcpPart(status: number, payload: unknown): unknown {
  if (status === 200) return withoutInternalIds(payload)
  const body =
    payload != null && typeof payload === 'object' ? (payload as Record<string, unknown>) : null
  return {
    status,
    problem: {
      ...(typeof body?.type === 'string' ? { type: body.type } : {}),
      ...(typeof body?.title === 'string' ? { title: body.title } : {}),
      status: typeof body?.status === 'number' ? body.status : status,
    },
  }
}

const { exchangeAuthorizationCode, refreshWithRefreshToken, revokeRefreshToken } = vi.hoisted(
  () => ({
    exchangeAuthorizationCode: vi.fn(),
    refreshWithRefreshToken: vi.fn(),
    revokeRefreshToken: vi.fn(),
  }),
)

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    exchangeAuthorizationCode,
    refreshWithRefreshToken,
    revokeRefreshToken,
  }
})

const REDIRECT = 'https://connector.example/cb'
const ALLOW = `${REDIRECT}|Example Connector`

async function setLimitHits(limitKey: string, hits: number): Promise<void> {
  await AppDataSource.query(
    `INSERT INTO \`rate_limit_hit\` (\`limit_key\`, \`hits\`, \`expires_at\`)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE \`hits\` = VALUES(\`hits\`), \`expires_at\` = VALUES(\`expires_at\`)`,
    [limitKey, hits, new Date(Date.now() + 10 * 60_000)],
  )
}

async function limitHits(limitKey: string): Promise<number> {
  const row = await AppDataSource.getRepository(RateLimitHit).findOne({ where: { limitKey } })
  return row?.hits ?? 0
}

function issuer(): string {
  return buildCognitoIssuerIdToken(
    process.env.AWS_REGION ?? 'us-east-2',
    process.env.COGNITO_USER_POOL_ID!,
  )
}

async function setAssistantFlag(on: boolean): Promise<void> {
  delete process.env.PLATFORM_ASSISTANT_MCP
  const repo = AppDataSource.getRepository(PlatformSetting)
  const existing = await repo.findOne({ where: { settingKey: 'platform.assistant_mcp' } })
  if (existing == null) {
    await repo.save(repo.create({ settingKey: 'platform.assistant_mcp', valueJson: on }))
    return
  }
  existing.valueJson = on
  await repo.save(existing)
}

function expectNoSetCookie(res: { headers: Record<string, unknown> }): void {
  expect(res.headers['set-cookie']).toBeUndefined()
}

function hidden(html: string, name: string): string {
  const match = html.match(new RegExp(`name="${name}" value="([^"]+)"`))
  if (match == null) throw new Error(`missing ${name}`)
  return match[1]!
}

async function signAccess(
  key: KeyLike,
  sub: string,
  originJti: string,
  username: string,
): Promise<string> {
  return new SignJWT({
    token_use: 'access',
    client_id: INTEGRATION_ASSISTANT_CLIENT_ID,
    scope: 'openid quiver/api.read',
    username,
    origin_jti: originJti,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setSubject(sub)
    .setIssuer(issuer())
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key)
}

async function signId(key: KeyLike, sub: string, email: string, nonce: string): Promise<string> {
  return new SignJWT({
    token_use: 'id',
    sub,
    email,
    nonce,
    'cognito:username': `user-${sub}`,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setIssuer(issuer())
    .setAudience(INTEGRATION_ASSISTANT_CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key)
}

describeDb('integration: assistant MCP over createApp', () => {
  let settings: AssistantSettingsHold | undefined

  beforeAll(async () => {
    settings = await holdAssistantSettings()
  }, ASSISTANT_SETTINGS_HOOK_TIMEOUT_MS)

  afterAll(async () => {
    await settings?.release()
  })

  afterEach(async () => {
    delete process.env.ASSISTANT_OAUTH_REDIRECT_URIS
    delete process.env.PLATFORM_ASSISTANT_MCP
    if (AppDataSource.isInitialized) await setAssistantFlag(false)
  })

  it('keeps the flag-off matrix, refuses a wildcard allowlist, and refuses to boot without credentials', async () => {
    applyIntegrationAuthEnv()
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(false)
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const domain = `${generateSlug()}.flag.test`
    const email = `ada@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Flag practice', type: 2 })
    await seedUser(AppDataSource, { orgId: org.id, email, isAdmin: true })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode,
    })

    expect((await request(app).get('/auth/assistant/connect')).status).toBe(404)
    expect((await request(app).get('/auth/assistant/authorize')).status).toBe(404)
    expect((await request(app).post('/assistant/oauth/token').type('form').send({})).status).toBe(
      404,
    )
    expect((await request(app).get('/.well-known/oauth-protected-resource')).status).toBe(404)
    expect(
      (await request(app).post('/mcp').send({ jsonrpc: '2.0', id: 1, method: 'initialize' }))
        .status,
    ).toBe(404)
    const bearer = await request(app)
      .get('/api/org-profile')
      .set('Authorization', 'Bearer not-a-token')
    expect(bearer.status).toBe(401)
    expect((await agent.get('/auth/session')).status).toBe(200)
    const cookie = await agent.get('/api/org-profile')
    expect(cookie.status).toBe(200)

    await setAssistantFlag(true)
    const on = await request(app).get('/.well-known/oauth-authorization-server')
    expect(on.status).toBe(200)
    await setAssistantFlag(false)
    const killed = await request(app).get('/.well-known/oauth-authorization-server')
    expect(killed.status).toBe(404)
    expect((await agent.get('/auth/session')).status).toBe(200)

    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = '*|Nope'
    await expect(createIntegrationApp(AppDataSource)).rejects.toThrow(/wildcard/)
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW

    await setAssistantFlag(true)
    delete process.env.COGNITO_ASSISTANT_APP_CLIENT_ID
    delete process.env.COGNITO_ASSISTANT_APP_CLIENT_SECRET
    await expect(
      createIntegrationApp(AppDataSource, { omitAssistantSecret: true }),
    ).rejects.toThrow(/assistant Cognito client secret is missing/)
    await setAssistantFlag(false)
    const booted = await createIntegrationApp(AppDataSource, { omitAssistantSecret: true })
    expect(booted.app).toBeTruthy()
  })

  it('connects, enforces the bearer matrix, matches the SPA, and leaves the session after disconnect', async () => {
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const domain = `${generateSlug()}.mcp.test`
    const email = `ada@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Practice', type: 2 })
    const other = await seedOrg(AppDataSource, { name: 'Other', type: 2 })
    const member = await seedOrg(AppDataSource, { name: 'Member practice', type: 2 })
    await seedRelationship(AppDataSource, {
      sourceOrgId: org.id,
      targetOrgId: member.id,
      context: RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code,
    })
    const sub = `sub-${generateSlug()}`
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email,
      isAdmin: true,
      cognitoSub: sub,
    })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const originJti = `origin-${generateSlug()}`
    const username = `user-${sub}`
    refreshWithRefreshToken.mockImplementation(async () => ({
      idToken: 'id',
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, username),
      refreshToken: 'cog-rotated',
    }))
    revokeRefreshToken.mockResolvedValue(undefined)

    const sidsBefore = new Set(
      (await AppDataSource.getRepository(ExpressSession).find()).map((row) => row.sid),
    )
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode,
      cognitoSub: sub,
      cognitoUsername: username,
    })
    const created = (await AppDataSource.getRepository(ExpressSession).find()).filter(
      (row) => !sidsBefore.has(row.sid),
    )
    expect(created.length).toBeGreaterThan(0)
    const verifier = `verifier-${generateSlug()}-0123456789`
    const started = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(verifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'cstate',
      })
    expect(started.status).toBe(302)
    expectNoSetCookie(started)
    const authorizeUrl = new URL(started.headers.location as string)
    const nonce = authorizeUrl.searchParams.get('nonce')
    const cognitoState = authorizeUrl.searchParams.get('state')
    if (nonce == null || cognitoState == null) throw new Error('authorize redirect')
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(idTokenSigningKey, sub, email, nonce),
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, username),
      refreshToken: 'cog-callback',
    })
    const callback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'cognito-code', state: cognitoState })
    expect(callback.status).toBe(200)
    expectNoSetCookie(callback)
    expect(callback.text).toContain('Allow assistant access')
    const slug = hidden(callback.text, 'slug')
    const csrf = hidden(callback.text, 'csrf')
    const approved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({ slug, csrf, decision: 'approve' })
    expect(approved.status).toBe(302)
    expectNoSetCookie(approved)
    const code = new URL(approved.headers.location as string).searchParams.get('code')
    if (code == null) throw new Error('missing code')
    const token = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    expect(token.status).toBe(200)
    expect(token.body.refresh_token).toEqual(expect.any(String))
    const access = token.body.access_token as string
    const refresh = token.body.refresh_token as string

    const cookieProfile = await agent.get('/api/org-profile')
    const cookieLocations = await agent.get('/api/locations')
    const cookieUnits = await agent.get('/api/operating-units')
    expect(cookieProfile.status).toBe(200)
    expect(cookieLocations.status).toBe(200)
    expect(cookieUnits.status).toBe(200)
    const bearerProfile = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${access}`)
    const bearerLocations = await request(app)
      .get('/api/locations')
      .set('Authorization', `Bearer ${access}`)
    const bearerUnits = await request(app)
      .get('/api/operating-units')
      .set('Authorization', `Bearer ${access}`)
    expect(bearerProfile.status).toBe(cookieProfile.status)
    expect(bearerProfile.body).toEqual(cookieProfile.body)
    expect(bearerLocations.body).toEqual(cookieLocations.body)
    expect(bearerUnits.body).toEqual(cookieUnits.body)

    const audits = AppDataSource.getRepository(AuditLog)
    const mcpBefore = await audits.count({
      where: { action: 'assistant.mcp', actorUserId: user.id },
    })
    const apiBefore = await audits.count({
      where: { action: 'assistant.api', actorUserId: user.id },
    })
    const mcp = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${access}`)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: {} },
      })
    expect(mcp.status).toBe(200)
    expect(mcp.body.result.isError).toBe(false)
    const body = mcp.body.result.structuredContent as {
      practice: unknown
      locations: unknown
      operatingUnits: unknown
    }
    const asTool = asMcpPart
    expect(body.practice).toEqual(asTool(cookieProfile.status, cookieProfile.body))
    expect(body.locations).toEqual(asTool(cookieLocations.status, cookieLocations.body))
    expect(body.operatingUnits).toEqual(asTool(cookieUnits.status, cookieUnits.body))
    expect(await audits.count({ where: { action: 'assistant.mcp', actorUserId: user.id } })).toBe(
      mcpBefore + 1,
    )
    expect(await audits.count({ where: { action: 'assistant.api', actorUserId: user.id } })).toBe(
      apiBefore,
    )

    const direct = await agent
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${access}`)
      .set('via', 'mcp')
      .set('x-quiver-authn-via', 'mcp')
    expect(direct.status).toBe(cookieProfile.status)
    const apiRow = await audits.findOne({
      where: { action: 'assistant.api', actorUserId: user.id },
      order: { id: 'DESC' },
    })
    expect(apiRow).not.toBeNull()
    expect(apiRow?.actingAsUserId).toBeNull()
    expect(JSON.stringify(apiRow?.details ?? {})).not.toContain('"via":"mcp"')

    const foreign = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${access}`)
      .set('Origin', 'https://evil.example')
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
    expect(foreign.status).toBe(403)
    expect(foreign.body.type).toBe('/problems/forbidden')
    const allowedOrigin = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${access}`)
      .set('Origin', 'https://connector.example')
      .send({ jsonrpc: '2.0', id: 3, method: 'tools/list' })
    expect(allowedOrigin.status).toBe(200)

    const cross = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${access}`)
      .set('X-Org-Context', other.slug)
    expect(cross.status).toBe(403)
    expect(cross.body.type).toBe('/problems/cross-org-denied')
    const home = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${access}`)
      .set('X-Org-Context', org.slug)
    expect(home.status).toBe(200)
    expect(home.body).toEqual(cookieProfile.body)
    const cookieMember = await agent.get('/api/org-profile').set('X-Org-Context', member.slug)
    expect(cookieMember.status).toBe(200)
    const bearerMember = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${access}`)
      .set('X-Org-Context', member.slug)
    expect(bearerMember.status).toBe(200)
    expect(bearerMember.body).toEqual(cookieMember.body)

    for (const call of [
      () => request(app).post('/api/org-profile').set('Authorization', `Bearer ${access}`),
      () => request(app).head('/api/org-profile').set('Authorization', `Bearer ${access}`),
      () => request(app).get('/api/org-profile/').set('Authorization', `Bearer ${access}`),
      () => request(app).get('/api/Org-Profile').set('Authorization', `Bearer ${access}`),
      () => request(app).get('/api/me/assistant-grant').set('Authorization', `Bearer ${access}`),
      () =>
        request(app)
          .post('/api/bullseye/preview')
          .set('Authorization', `Bearer ${access}`)
          .send({}),
    ]) {
      expect((await call()).status).toBe(401)
    }
    const cookieGrant = await agent.get('/api/me/assistant-grant')
    expect(cookieGrant.status).toBe(200)
    expect(cookieGrant.body).toMatchObject({ enabled: true, status: 'connected' })

    const fallback = await agent.get('/api/org-profile').set('Authorization', 'Bearer not-a-jwt')
    expect(fallback.status).toBe(401)

    await AppDataSource.getRepository(Org).update({ id: org.id }, { deactivatedAt: new Date() })
    expect(
      (await request(app).get('/api/org-profile').set('Authorization', `Bearer ${access}`)).status,
    ).toBe(401)
    await AppDataSource.getRepository(Org).update({ id: org.id }, { deactivatedAt: null })

    const grants = AppDataSource.getRepository(AssistantOauthGrant)
    const beforeDisconnect = await grants.findOneOrFail({ where: { userId: user.id } })
    expect(beforeDisconnect.cognitoRefreshCiphertext).toEqual(expect.any(String))
    revokeRefreshToken.mockRejectedValueOnce(new Error('cognito down'))
    const failedDisconnect = await agent.post('/api/me/assistant-grant/disconnect')
    expect(failedDisconnect.status).toBe(204)
    const failedRow = await grants.findOneOrFail({ where: { userId: user.id } })
    expect(failedRow.status).toBe('revoked')
    expect(failedRow.cognitoRefreshCiphertext).toBe(beforeDisconnect.cognitoRefreshCiphertext)
    const failedAudit = await audits.findOne({
      where: { action: 'assistant.disconnect', actorUserId: user.id },
      order: { id: 'DESC' },
    })
    expect(failedAudit?.details).toMatchObject({ cognitoRevoke: 'failed' })
    const disconnects = await audits.count({
      where: { action: 'assistant.disconnect', actorUserId: user.id },
    })
    revokeRefreshToken.mockResolvedValue(undefined)
    const retriedDisconnect = await agent.post('/api/me/assistant-grant/disconnect')
    expect(retriedDisconnect.status).toBe(204)
    const cleared = await grants.findOneOrFail({ where: { userId: user.id } })
    expect(cleared.cognitoRefreshCiphertext).toBeNull()
    expect(
      await audits.count({
        where: { action: 'assistant.disconnect', actorUserId: user.id },
      }),
    ).toBe(disconnects)

    const revoked = await request(app)
      .post('/assistant/oauth/revoke')
      .type('form')
      .send({ token: refresh })
    expect(revoked.status).toBe(200)
    expect(
      (await request(app).get('/api/org-profile').set('Authorization', `Bearer ${access}`)).status,
    ).toBe(401)
    expect(
      (
        await request(app)
          .post('/mcp')
          .set('Authorization', `Bearer ${access}`)
          .send({
            jsonrpc: '2.0',
            id: 4,
            method: 'tools/call',
            params: { name: 'get_practice', arguments: {} },
          })
      ).status,
    ).toBe(401)
    expect((await agent.get('/auth/session')).status).toBe(200)
    expect((await agent.get('/api/org-profile')).status).toBe(200)
    const grant = await AppDataSource.getRepository(AssistantOauthGrant).findOne({
      where: { userId: user.id },
    })
    expect(grant?.status).toBe('revoked')
    expect(grant?.connectorRefreshHash).toBeNull()
    expect(grant?.previousConnectorRefreshHash).toBeNull()

    await setAssistantFlag(false)
    expect(
      (await request(app).post('/mcp').send({ jsonrpc: '2.0', id: 1, method: 'initialize' }))
        .status,
    ).toBe(404)
    expect((await request(app).get('/auth/assistant/authorize')).status).toBe(404)
    expect((await agent.get('/auth/session')).status).toBe(200)
  })

  it('fails closed for a platform-org user on callback, Connect, and Bearer', async () => {
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const domain = `${generateSlug()}.op.test`
    const email = `op@${domain}`
    const platform = await seedOrg(AppDataSource, {
      name: 'Platform',
      type: PLATFORM_ORG_TYPE_CODE,
    })
    const sub = `sub-${generateSlug()}`
    await seedUser(AppDataSource, { orgId: platform.id, email, isAdmin: true, cognitoSub: sub })
    await seedAuthDomain(AppDataSource, {
      orgId: platform.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const agent = request.agent(app)
    await loginWithMockJwtCallback(agent, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode,
      cognitoSub: sub,
    })
    const connectPage = await agent.get('/auth/assistant/connect')
    expect(connectPage.status).toBe(200)
    expectNoSetCookie(connectPage)
    const csrf = hidden(connectPage.text, 'csrf')
    const connect = await agent
      .post('/auth/assistant/connect')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({ csrf })
    expect(connect.status).toBe(401)
    expect(connect.text).toContain('Platform operators cannot connect')
    expectNoSetCookie(connect)

    const verifier = `verifier-${generateSlug()}-0123456789`
    const started = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(verifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'op',
      })
    const authorizeUrl = new URL(started.headers.location as string)
    const nonce = authorizeUrl.searchParams.get('nonce')!
    const cognitoState = authorizeUrl.searchParams.get('state')!
    const originJti = `origin-${generateSlug()}`
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(idTokenSigningKey, sub, email, nonce),
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
      refreshToken: 'cog-operator',
    })
    const callback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: cognitoState })
    expect(callback.status).toBe(401)
    expect(callback.text).toContain('Platform operators cannot connect')
    const operator = await AppDataSource.getRepository(User).findOneOrFail({ where: { email } })
    expect(
      await AppDataSource.getRepository(AssistantOauthGrant).findOne({
        where: { userId: operator.id },
      }),
    ).toBeNull()

    const practice = await seedOrg(AppDataSource, { name: 'Was practice', type: 2 })
    const practiceEmail = `ada@${generateSlug()}.was.test`
    const practiceSub = `sub-${generateSlug()}`
    const practiceUser = await seedUser(AppDataSource, {
      orgId: practice.id,
      email: practiceEmail,
      isAdmin: true,
      cognitoSub: practiceSub,
    })
    const practiceOrigin = `origin-${generateSlug()}`
    refreshWithRefreshToken.mockImplementation(async () => ({
      idToken: 'id',
      accessToken: await signAccess(
        idTokenSigningKey,
        practiceSub,
        practiceOrigin,
        `user-${practiceSub}`,
      ),
      refreshToken: 'cog-rotated',
    }))
    const practiceVerifier = `verifier-${generateSlug()}-0123456789`
    const practiceStart = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(practiceVerifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'practice',
      })
    const practiceUrl = new URL(practiceStart.headers.location as string)
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(
        idTokenSigningKey,
        practiceSub,
        practiceEmail,
        practiceUrl.searchParams.get('nonce')!,
      ),
      accessToken: await signAccess(
        idTokenSigningKey,
        practiceSub,
        practiceOrigin,
        `user-${practiceSub}`,
      ),
      refreshToken: 'cog-practice',
    })
    const practiceCallback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c2', state: practiceUrl.searchParams.get('state') })
    const practiceApproved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({
        slug: hidden(practiceCallback.text, 'slug'),
        csrf: hidden(practiceCallback.text, 'csrf'),
        decision: 'approve',
      })
    const practiceCode = new URL(practiceApproved.headers.location as string).searchParams.get(
      'code',
    )
    const practiceToken = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code: practiceCode,
      redirect_uri: REDIRECT,
      code_verifier: practiceVerifier,
    })
    expect(practiceToken.status).toBe(200)
    await AppDataSource.getRepository(Org).update(
      { id: practice.id },
      { type: PLATFORM_ORG_TYPE_CODE },
    )
    const denied = await request(app)
      .get('/api/org-profile')
      .set('Authorization', `Bearer ${practiceToken.body.access_token as string}`)
    expect(denied.status).toBe(401)
    const customer = await seedOrg(AppDataSource, { name: 'Customer practice', type: 2 })
    const mcpBefore = await AppDataSource.getRepository(AuditLog).count({
      where: { action: 'assistant.mcp', actorUserId: practiceUser.id },
    })
    const mcpDenied = await request(app)
      .post('/mcp')
      .set('Authorization', `Bearer ${practiceToken.body.access_token as string}`)
      .send({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'get_practice', arguments: { practiceSlug: customer.slug } },
      })
    expect(mcpDenied.status).toBe(401)
    expect(
      await AppDataSource.getRepository(AuditLog).count({
        where: { action: 'assistant.mcp', actorUserId: practiceUser.id },
      }),
    ).toBe(mcpBefore)
    const failure = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'LOGIN_FAILURE', actorUserId: practiceUser.id },
      order: { id: 'DESC' },
    })
    expect(failure?.details).toMatchObject({ reason: 'operator_not_allowed' })
  })

  it('rejects an off-list redirect, a mismatched token redirect, and a cross-site or bad consent CSRF', async () => {
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const off = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: 'https://evil.example/cb',
        code_challenge: pkceS256Challenge('verifier-0123456789abcd'),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'x',
      })
    expect(off.status).toBe(400)
    const star = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: '*',
        code_challenge: pkceS256Challenge('verifier-0123456789abcd'),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'x',
      })
    expect(star.status).toBe(400)
    expect((await request(app).get('/auth/assistant/consent')).status).toBe(404)

    const domain = `${generateSlug()}.csrf.test`
    const email = `ada@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'CSRF practice', type: 2 })
    const sub = `sub-${generateSlug()}`
    await seedUser(AppDataSource, { orgId: org.id, email, isAdmin: true, cognitoSub: sub })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const originJti = `origin-${generateSlug()}`
    const verifier = `verifier-${generateSlug()}-0123456789`
    const started = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(verifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'csrf',
      })
    const authorizeUrl = new URL(started.headers.location as string)
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(idTokenSigningKey, sub, email, authorizeUrl.searchParams.get('nonce')!),
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
      refreshToken: 'cog-csrf',
    })
    const callback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: authorizeUrl.searchParams.get('state') })
    const slug = hidden(callback.text, 'slug')
    const csrf = hidden(callback.text, 'csrf')
    const cross = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', 'https://evil.example')
      .type('form')
      .send({ slug, csrf, decision: 'approve' })
    expect(cross.status).toBe(400)
    const bad = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({ slug, csrf: 'not-the-token', decision: 'approve' })
    expect(bad.status).toBe(400)
    const csrfUser = await AppDataSource.getRepository(User).findOneOrFail({ where: { email } })
    expect(
      await AppDataSource.getRepository(AssistantOauthGrant).count({
        where: { userId: csrfUser.id },
      }),
    ).toBe(0)

    const agentA = request.agent(app)
    const agentB = request.agent(app)
    await loginWithMockJwtCallback(agentA, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode,
      cognitoSub: sub,
    })
    await loginWithMockJwtCallback(agentB, {
      app,
      email,
      idTokenSigningKey,
      exchangeAuthorizationCode,
      cognitoSub: sub,
    })
    const pageA = await agentA.get('/auth/assistant/connect')
    const posted = await agentB
      .post('/auth/assistant/connect')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({ csrf: hidden(pageA.text, 'csrf') })
    expect(posted.status).toBe(400)

    const approved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({ slug, csrf, decision: 'approve' })
    expect(approved.status).toBe(302)
    const code = new URL(approved.headers.location as string).searchParams.get('code')
    refreshWithRefreshToken.mockResolvedValue({
      idToken: 'id',
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
      refreshToken: 'cog-rotated',
    })
    const mismatched = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: 'https://other.example/cb',
      code_verifier: verifier,
    })
    expect(mismatched.status).toBe(400)
    expect(mismatched.body.error).toBe('invalid_grant')
    const grant = await AppDataSource.getRepository(AssistantOauthGrant).findOne({
      where: { oauthClientId: INTEGRATION_ASSISTANT_CLIENT_ID },
      order: { id: 'DESC' },
    })
    expect(grant?.status).toBe('active')
  })

  it('treats an access token from before reconnect as stale_token', async () => {
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const domain = `${generateSlug()}.stale.test`
    const email = `ada@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Stale', type: 2 })
    const sub = `sub-${generateSlug()}`
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email,
      cognitoSub: sub,
      isAdmin: true,
    })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    revokeRefreshToken.mockResolvedValue(undefined)

    async function connect(originJti: string): Promise<string> {
      const verifier = `verifier-${generateSlug()}-0123456789`
      refreshWithRefreshToken.mockImplementation(async () => ({
        idToken: 'id',
        accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
        refreshToken: `cog-${originJti}`,
      }))
      const started = await request(app)
        .get('/auth/assistant/authorize')
        .query({
          response_type: 'code',
          redirect_uri: REDIRECT,
          code_challenge: pkceS256Challenge(verifier),
          code_challenge_method: 'S256',
          scope: 'openid quiver/api.read',
          state: originJti,
        })
      const url = new URL(started.headers.location as string)
      exchangeAuthorizationCode.mockResolvedValueOnce({
        idToken: await signId(idTokenSigningKey, sub, email, url.searchParams.get('nonce')!),
        accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
        refreshToken: `callback-${originJti}`,
      })
      const callback = await request(app)
        .get('/auth/assistant/callback')
        .query({ code: originJti, state: url.searchParams.get('state') })
      const approved = await request(app)
        .post('/auth/assistant/consent')
        .set('Origin', process.env.API_PUBLIC_BASE_URL!)
        .type('form')
        .send({
          slug: hidden(callback.text, 'slug'),
          csrf: hidden(callback.text, 'csrf'),
          decision: 'approve',
        })
      const code = new URL(approved.headers.location as string).searchParams.get('code')
      const token = await request(app).post('/assistant/oauth/token').type('form').send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      })
      expect(token.status).toBe(200)
      return token.body.access_token as string
    }

    const first = await connect(`origin-${generateSlug()}`)
    const second = await connect(`origin-${generateSlug()}`)
    const stale = await request(app).get('/api/org-profile').set('Authorization', `Bearer ${first}`)
    expect(stale.status).toBe(401)
    const row = await AppDataSource.getRepository(AuditLog).findOne({
      where: { action: 'LOGIN_FAILURE', actorUserId: user.id },
      order: { id: 'DESC' },
    })
    expect(row?.details).toMatchObject({ reason: 'stale_token' })
    const fresh = await request(app).get('/api/locations').set('Authorization', `Bearer ${second}`)
    expect(fresh.status).not.toBe(401)
  })

  it('runs the refresh CAS, code consume, revoke, and limiter SQL', async () => {
    applyIntegrationAuthEnv()
    process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
    await setAssistantFlag(true)
    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const domain = `${generateSlug()}.sql.test`
    const email = `ada@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'SQL', type: 2 })
    const sub = `sub-${generateSlug()}`
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email,
      cognitoSub: sub,
      isAdmin: true,
    })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })
    const originJti = `origin-${generateSlug()}`
    const verifier = `verifier-${generateSlug()}-0123456789`
    refreshWithRefreshToken.mockImplementation(async () => ({
      idToken: 'id',
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
      refreshToken: 'cog-rotated',
    }))
    revokeRefreshToken.mockResolvedValue(undefined)
    const started = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(verifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'sql',
      })
    const url = new URL(started.headers.location as string)
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(idTokenSigningKey, sub, email, url.searchParams.get('nonce')!),
      accessToken: await signAccess(idTokenSigningKey, sub, originJti, `user-${sub}`),
      refreshToken: 'cog-callback',
    })
    const callback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c', state: url.searchParams.get('state') })
    const approved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({
        slug: hidden(callback.text, 'slug'),
        csrf: hidden(callback.text, 'csrf'),
        decision: 'approve',
      })
    const code = new URL(approved.headers.location as string).searchParams.get('code')!
    const token = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    expect(token.status).toBe(200)
    const replay = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      code_verifier: verifier,
    })
    expect(replay.status).toBe(400)
    expect(replay.body.error).toBe('invalid_grant')
    const afterReplay = await AppDataSource.getRepository(AssistantOauthGrant).findOneOrFail({
      where: { userId: user.id },
    })
    expect(afterReplay.status).toBe('revoked')

    const limiter = new TypeOrmAssistantLimiter(AppDataSource)
    const bucket = `revoke:${generateSlug()}`
    expect(await limiter.allow(bucket, 1)).toBe(true)
    expect(await limiter.allow(bucket, 1)).toBe(false)

    const secondOrigin = `origin-${generateSlug()}`
    const secondVerifier = `verifier-${generateSlug()}-0123456789`
    refreshWithRefreshToken.mockImplementation(async () => ({
      idToken: 'id',
      accessToken: await signAccess(idTokenSigningKey, sub, secondOrigin, `user-${sub}`),
      refreshToken: 'cog-rotated-2',
    }))
    const secondStart = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(secondVerifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'sql2',
      })
    const secondUrl = new URL(secondStart.headers.location as string)
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(idTokenSigningKey, sub, email, secondUrl.searchParams.get('nonce')!),
      accessToken: await signAccess(idTokenSigningKey, sub, secondOrigin, `user-${sub}`),
      refreshToken: 'cog-callback-2',
    })
    const secondCallback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c2', state: secondUrl.searchParams.get('state') })
    const secondApproved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({
        slug: hidden(secondCallback.text, 'slug'),
        csrf: hidden(secondCallback.text, 'csrf'),
        decision: 'approve',
      })
    expect(secondApproved.status).toBe(302)
    const secondCode = new URL(secondApproved.headers.location as string).searchParams.get('code')!
    const tx = await AppDataSource.getRepository(AssistantOauthTransaction).findOneOrFail({
      where: { slug: hidden(secondCallback.text, 'slug') },
    })
    tx.codeExpiresAt = new Date('2020-01-01T00:00:00.000Z')
    await AppDataSource.getRepository(AssistantOauthTransaction).save(tx)
    const late = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code: secondCode,
      redirect_uri: REDIRECT,
      code_verifier: secondVerifier,
    })
    expect(late.status).toBe(400)
    const still = await AppDataSource.getRepository(AssistantOauthGrant).findOneOrFail({
      where: { userId: user.id },
    })
    expect(still.status).toBe('active')
    await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(`verifier-${generateSlug()}-0123456789`),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'cleanup',
      })
    let cleared = false
    for (let i = 0; i < 20; i += 1) {
      const row = await AppDataSource.getRepository(AssistantOauthTransaction).findOne({
        where: { id: tx.id },
      })
      if (row?.authorizationCodeHash == null) {
        cleared = true
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    expect(cleared).toBe(true)

    const thirdOrigin = `origin-${generateSlug()}`
    const thirdVerifier = `verifier-${generateSlug()}-0123456789`
    refreshWithRefreshToken.mockImplementation(async () => ({
      idToken: 'id',
      accessToken: await signAccess(idTokenSigningKey, sub, thirdOrigin, `user-${sub}`),
      refreshToken: 'cog-rotated-3',
    }))
    const thirdStart = await request(app)
      .get('/auth/assistant/authorize')
      .query({
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge: pkceS256Challenge(thirdVerifier),
        code_challenge_method: 'S256',
        scope: 'openid quiver/api.read',
        state: 'sql3',
      })
    const thirdUrl = new URL(thirdStart.headers.location as string)
    exchangeAuthorizationCode.mockResolvedValueOnce({
      idToken: await signId(idTokenSigningKey, sub, email, thirdUrl.searchParams.get('nonce')!),
      accessToken: await signAccess(idTokenSigningKey, sub, thirdOrigin, `user-${sub}`),
      refreshToken: 'cog-callback-3',
    })
    const thirdCallback = await request(app)
      .get('/auth/assistant/callback')
      .query({ code: 'c3', state: thirdUrl.searchParams.get('state') })
    const thirdApproved = await request(app)
      .post('/auth/assistant/consent')
      .set('Origin', process.env.API_PUBLIC_BASE_URL!)
      .type('form')
      .send({
        slug: hidden(thirdCallback.text, 'slug'),
        csrf: hidden(thirdCallback.text, 'csrf'),
        decision: 'approve',
      })
    const thirdCode = new URL(thirdApproved.headers.location as string).searchParams.get('code')
    const thirdToken = await request(app).post('/assistant/oauth/token').type('form').send({
      grant_type: 'authorization_code',
      code: thirdCode,
      redirect_uri: REDIRECT,
      code_verifier: thirdVerifier,
    })
    expect(thirdToken.status).toBe(200)
    const rotated = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: thirdToken.body.refresh_token as string,
      })
    expect(rotated.status).toBe(200)
    const swapped = await AppDataSource.getRepository(AssistantOauthGrant).findOneOrFail({
      where: { userId: user.id },
    })
    expect(swapped.refreshGeneration).toBe(1)
    expect(swapped.previousConnectorRefreshHash).not.toBeNull()
    const reuse = await request(app)
      .post('/assistant/oauth/token')
      .type('form')
      .send({
        grant_type: 'refresh_token',
        refresh_token: thirdToken.body.refresh_token as string,
      })
    expect(reuse.status).toBe(400)
    const dead = await AppDataSource.getRepository(AssistantOauthGrant).findOneOrFail({
      where: { userId: user.id },
    })
    expect(dead.status).toBe('revoked')
    expect(dead.connectorRefreshHash).toBeNull()
    expect(dead.previousConnectorRefreshHash).toBeNull()
  })

  it('returns null for missing store rows and rejects a conditional write that does not match', async () => {
    const uow = new TypeOrmAssistantUnitOfWork(AppDataSource)
    const none = '0'.repeat(64)
    expect(await uow.grants.findByUserClient(-1, 'missing-client')).toBeNull()
    expect(await uow.grants.findByConnectorHash(none)).toBeNull()
    expect(await uow.grants.findByPreviousHash(none)).toBeNull()
    expect(await uow.grants.findById(-1)).toBeNull()
    expect(await uow.txs.findBySlug('missing-slug')).toBeNull()
    expect(await uow.txs.findByStateHash(none)).toBeNull()
    expect(await uow.txs.findByCodeHash(none)).toBeNull()
    expect(
      await uow.grants.compareAndSwapRefresh({
        id: -1,
        expectedHash: none,
        newHash: 'b'.repeat(64),
        idleExpiresAt: new Date(),
      }),
    ).toBe(false)
    expect(await uow.grants.revokeActive(-1, 1, new Date())).toBeNull()
    expect(await uow.grants.setActiveCiphertext(-1, 1, 'cipher')).toBe(false)
    expect(
      await uow.grants.claimOpaqueRefresh({
        id: -1,
        newHash: 'c'.repeat(64),
        absoluteExpiresAt: new Date(),
        idleExpiresAt: new Date(),
      }),
    ).toBe(false)
    expect(await uow.txs.claimApprove('missing-slug', none, 'd'.repeat(64), new Date())).toBe(false)
    expect(await uow.txs.consumeCode(none, new Date())).toBe('missing')
    expect(await uow.txs.listExpiredWithoutCode(new Date(0), 5)).toEqual([])
    expect(await uow.txs.listExpiredCodes(new Date(0), 5)).toEqual([])

    const org = await seedOrg(AppDataSource, { name: 'Store misses', type: 2 })
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `store@${generateSlug()}.test`,
      cognitoSub: `sub-${generateSlug()}`,
    })
    const clientId = `client-${generateSlug()}`
    const hash = () => randomBytes(32).toString('hex')
    const stateHash = hash()
    const nonceHash = hash()
    const csrfHash = hash()
    const codeHash = hash()
    const staleState = hash()
    const staleNonce = hash()
    const staleCsrf = hash()
    const expiredState = hash()
    const expiredNonce = hash()
    const expiredCsrf = hash()
    const expiredCodeHash = hash()
    const consumedCsrf = hash()
    const opaqueHash = hash()
    const secondOpaque = hash()
    const now = new Date()
    const later = new Date(now.getTime() + 60_000)
    const earlier = new Date(now.getTime() - 60_000)
    const inserted = await uow.run(async (scope) => {
      const grant = await scope.grants.insert({
        slug: generateSlug(),
        userId: user.id,
        oauthClientId: clientId,
        cognitoUsername: 'ada',
        status: 'active',
        generation: 1,
        cognitoOriginJti: 'origin',
        cognitoRefreshCiphertext: 'cipher',
        connectorRefreshHash: null,
        previousConnectorRefreshHash: null,
        refreshGeneration: 0,
        connectorRefreshExpiresAt: null,
        connectorRefreshIdleExpiresAt: null,
        connectedAt: now,
        revokedAt: null,
      })
      const tx = await scope.txs.insert({
        slug: generateSlug(),
        kind: 'connector',
        userId: user.id,
        connectorRedirectUri: REDIRECT,
        connectorState: 'st',
        connectorCodeChallenge: 'challenge',
        cognitoPkceVerifierCiphertext: 'pkce',
        cognitoRefreshCiphertext: 'cog',
        cognitoUsername: 'ada',
        cognitoOriginJti: 'origin',
        cognitoStateHash: stateHash,
        nonceHash,
        csrfTokenHash: csrfHash,
        authorizationCodeHash: codeHash,
        expiresAt: later,
        codeExpiresAt: later,
        consumedAt: null,
      })
      const stale = await scope.txs.insert({
        slug: generateSlug(),
        kind: 'settings',
        userId: null,
        connectorRedirectUri: null,
        connectorState: null,
        connectorCodeChallenge: null,
        cognitoPkceVerifierCiphertext: null,
        cognitoRefreshCiphertext: null,
        cognitoUsername: null,
        cognitoOriginJti: null,
        cognitoStateHash: staleState,
        nonceHash: staleNonce,
        csrfTokenHash: staleCsrf,
        authorizationCodeHash: null,
        expiresAt: earlier,
        codeExpiresAt: null,
        consumedAt: null,
      })
      const expiredCode = await scope.txs.insert({
        slug: generateSlug(),
        kind: 'connector',
        userId: user.id,
        connectorRedirectUri: REDIRECT,
        connectorState: 'old',
        connectorCodeChallenge: 'challenge',
        cognitoPkceVerifierCiphertext: null,
        cognitoRefreshCiphertext: 'cog',
        cognitoUsername: 'ada',
        cognitoOriginJti: null,
        cognitoStateHash: expiredState,
        nonceHash: expiredNonce,
        csrfTokenHash: expiredCsrf,
        authorizationCodeHash: expiredCodeHash,
        expiresAt: later,
        codeExpiresAt: earlier,
        consumedAt: null,
      })
      return { grant, tx, stale, expiredCode }
    })

    expect(await uow.txs.listExpiredWithoutCode(now, 20)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: inserted.stale.id })]),
    )
    expect(await uow.txs.listExpiredCodes(now, 20)).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: inserted.expiredCode.id })]),
    )
    expect(await uow.txs.consumeCode(expiredCodeHash, now)).toBe('expired')
    expect(await uow.txs.claimApprove(inserted.tx.slug, '0'.repeat(64), consumedCsrf, now)).toBe(
      false,
    )
    expect(await uow.txs.claimApprove(inserted.tx.slug, csrfHash, consumedCsrf, now)).toBe(true)
    expect(await uow.txs.claimApprove(inserted.tx.slug, csrfHash, hash(), now)).toBe(false)
    inserted.tx.connectorState = 'updated'
    await uow.txs.update(inserted.tx)
    expect((await uow.txs.findBySlug(inserted.tx.slug))?.connectorState).toBe('updated')
    expect(await uow.txs.consumeCode(codeHash, now)).toBe('consumed')
    expect(await uow.txs.consumeCode(codeHash, now)).toBe('replay')

    expect(
      await uow.grants.claimOpaqueRefresh({
        id: inserted.grant.id,
        newHash: opaqueHash,
        absoluteExpiresAt: later,
        idleExpiresAt: later,
      }),
    ).toBe(true)
    expect(
      await uow.grants.claimOpaqueRefresh({
        id: inserted.grant.id,
        newHash: secondOpaque,
        absoluteExpiresAt: later,
        idleExpiresAt: later,
      }),
    ).toBe(false)
    expect(
      await uow.grants.compareAndSwapRefresh({
        id: inserted.grant.id,
        expectedHash: '0'.repeat(64),
        newHash: 'e'.repeat(64),
        idleExpiresAt: later,
      }),
    ).toBe(false)
    expect(
      await uow.grants.setActiveCiphertext(
        inserted.grant.id,
        inserted.grant.generation,
        'next-cipher',
      ),
    ).toBe(true)
    await uow.grants.replace({ ...inserted.grant, cognitoUsername: 'renamed' })
    expect((await uow.grants.findById(inserted.grant.id))?.cognitoUsername).toBe('renamed')
    const revoked = await uow.grants.revokeActive(inserted.grant.id, inserted.grant.generation, now)
    expect(revoked?.status).toBe('revoked')
    expect(revoked?.connectorRefreshHash).toBeNull()
    expect(
      await uow.grants.revokeActive(inserted.grant.id, inserted.grant.generation, now),
    ).toBeNull()
    expect(
      await uow.grants.setActiveCiphertext(inserted.grant.id, inserted.grant.generation, 'after'),
    ).toBe(false)
    const beforeClear = await uow.grants.findById(inserted.grant.id)
    expect(
      await uow.grants.clearRevokedCiphertext({
        id: inserted.grant.id,
        expectedCiphertext: 'not-the-value',
        generation: beforeClear?.generation ?? 0,
      }),
    ).toBe(false)
    expect((await uow.grants.findById(inserted.grant.id))?.cognitoRefreshCiphertext).toBe(
      beforeClear?.cognitoRefreshCiphertext,
    )
    expect(
      await uow.grants.clearRevokedCiphertext({
        id: inserted.grant.id,
        expectedCiphertext: beforeClear?.cognitoRefreshCiphertext ?? '',
        generation: beforeClear?.generation ?? 0,
      }),
    ).toBe(true)
    expect((await uow.grants.findById(inserted.grant.id))?.cognitoRefreshCiphertext).toBeNull()
    await uow.txs.deleteById(inserted.stale.id)
    expect(await uow.txs.findBySlug(inserted.stale.slug)).toBeNull()
  })

  it('keeps a reinstalled Cognito refresh when a revoke is still in flight', async () => {
    const org = await seedOrg(AppDataSource, { name: 'Race practice', type: 2 })
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `race@${generateSlug()}.test`,
      isAdmin: true,
    })
    const cipher = {
      async encrypt(_purpose: string, subject: string, plaintext: string) {
        return `${subject}:${plaintext}`
      },
      async decrypt(_purpose: string, subject: string, ciphertext: string) {
        const prefix = `${subject}:`
        if (!ciphertext.startsWith(prefix)) throw new Error('cipher subject')
        return ciphertext.slice(prefix.length)
      },
    }
    let release!: () => void
    const blocked = new Promise<void>((resolve) => {
      release = resolve
    })
    let entered!: () => void
    const started = new Promise<void>((resolve) => {
      entered = resolve
    })
    const uow = new TypeOrmAssistantUnitOfWork(AppDataSource)
    const clientId = `client-${generateSlug()}`
    const service = new AssistantGrantService(uow, cipher, async () => {
      entered()
      await blocked
    })
    const input = {
      userId: user.id,
      actorOrgId: org.id,
      oauthClientId: clientId,
      cognitoUsername: 'ada',
      cognitoOriginJti: 'origin-old',
    }
    await service.installOn(uow.grants, { ...input, cognitoRefresh: 'old-refresh' })
    const pending = service.disconnect(user.id, clientId, org.id, silentAssistantAudit)
    await started
    const replaced = await service.installOn(uow.grants, {
      ...input,
      cognitoRefresh: 'new-refresh',
      cognitoOriginJti: 'origin-new',
    })
    release()
    await pending
    const row = await uow.grants.findById(replaced.grant.id)
    expect(row?.status).toBe('active')
    expect(row?.generation).toBe(2)
    expect(await service.readCognitoRefresh(row!)).toBe('new-refresh')
  })

  describe('practice switching', () => {
    let app: Express
    let signingKey: KeyLike
    let access = ''
    let refresh = ''
    let userId = 0
    let home!: { id: number; slug: string }
    let member!: { id: number; slug: string }
    let network!: { id: number; slug: string }
    let stakeholder!: { id: number; slug: string }
    let unreachable!: { id: number; slug: string }
    let platform!: { id: number; slug: string }
    let agent!: ReturnType<typeof request.agent>
    let impersonatedId = 0
    let email = ''
    let sub = ''
    let username = ''
    let originJti = ''
    const deniedBody = { type: '/problems/cross-org-denied', status: 403 }
    const asTool = asMcpPart
    const call = (body: unknown) =>
      request(app).post('/mcp').set('Authorization', `Bearer ${access}`).send(body)
    const toolCall = (id: number, name: string, args: unknown) => ({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name, arguments: args },
    })
    const project = (body: { practices: { orgSlug: string; name: string }[] }) => ({
      practices: body.practices.map((row) => ({
        slug: row.orgSlug,
        name: row.name,
      })),
    })

    beforeAll(async () => {
      applyIntegrationAuthEnv()
      process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
      const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
      process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(sys.id)
      await setAssistantFlag(true)
      const started = await createIntegrationApp(AppDataSource)
      app = started.app
      signingKey = started.idTokenSigningKey
      const domain = `${generateSlug()}.switch.test`
      email = `ada@${domain}`
      home = await seedOrg(AppDataSource, { name: 'Home practice', type: 2 })
      member = await seedOrg(AppDataSource, { name: 'Member practice', type: 2 })
      network = await seedOrg(AppDataSource, { name: 'Reached network', type: 1 })
      stakeholder = await seedOrg(AppDataSource, { name: 'Stakeholder target', type: 2 })
      unreachable = await seedOrg(AppDataSource, { name: 'Unreachable', type: 2 })
      platform = await seedOrg(AppDataSource, { name: 'Platform', type: PLATFORM_ORG_TYPE_CODE })
      await seedRelationship(AppDataSource, {
        sourceOrgId: home.id,
        targetOrgId: member.id,
        context: RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code,
      })
      await seedRelationship(AppDataSource, {
        sourceOrgId: home.id,
        targetOrgId: network.id,
        context: RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code,
      })
      await seedRelationship(AppDataSource, {
        sourceOrgId: home.id,
        targetOrgId: stakeholder.id,
        context: RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code,
      })
      const subId = `sub-${generateSlug()}`
      const user = await seedUser(AppDataSource, {
        orgId: home.id,
        email,
        isAdmin: true,
        cognitoSub: subId,
      })
      userId = user.id
      sub = subId
      username = `user-${sub}`
      originJti = `origin-${generateSlug()}`
      const impersonated = await seedUser(AppDataSource, {
        orgId: member.id,
        email: `imp@${generateSlug()}.test`,
        isAdmin: false,
      })
      impersonatedId = impersonated.id
      await seedAuthDomain(AppDataSource, {
        orgId: home.id,
        domain,
        providerType: 'cognito_native',
        syncStatus: 'active',
      })
      refreshWithRefreshToken.mockImplementation(async () => ({
        idToken: 'id',
        accessToken: await signAccess(signingKey, sub, originJti, username),
        refreshToken: 'cog-rotated',
      }))
      agent = request.agent(app)
      await loginWithMockJwtCallback(agent, {
        app,
        email,
        idTokenSigningKey: signingKey,
        exchangeAuthorizationCode,
        cognitoSub: sub,
        cognitoUsername: username,
      })
      await issueAssistantGrant()
    }, 120_000)

    async function issueAssistantGrant() {
      const verifier = `verifier-${generateSlug()}-0123456789`
      const authorize = await request(app)
        .get('/auth/assistant/authorize')
        .query({
          response_type: 'code',
          redirect_uri: REDIRECT,
          code_challenge: pkceS256Challenge(verifier),
          code_challenge_method: 'S256',
          scope: 'openid quiver/api.read',
          state: 'switch',
        })
      const authorizeUrl = new URL(authorize.headers.location as string)
      exchangeAuthorizationCode.mockResolvedValueOnce({
        idToken: await signId(signingKey, sub, email, authorizeUrl.searchParams.get('nonce')!),
        accessToken: await signAccess(signingKey, sub, originJti, username),
        refreshToken: 'cog-switch',
      })
      const callback = await request(app)
        .get('/auth/assistant/callback')
        .query({ code: 'cognito-code', state: authorizeUrl.searchParams.get('state') })
      const approved = await request(app)
        .post('/auth/assistant/consent')
        .set('Origin', process.env.API_PUBLIC_BASE_URL!)
        .type('form')
        .send({
          slug: hidden(callback.text, 'slug'),
          csrf: hidden(callback.text, 'csrf'),
          decision: 'approve',
        })
      const code = new URL(approved.headers.location as string).searchParams.get('code')
      const token = await request(app).post('/assistant/oauth/token').type('form').send({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      })
      expect(token.status, JSON.stringify(token.body)).toBe(200)
      access = token.body.access_token as string
      refresh = token.body.refresh_token as string
    }

    beforeEach(async () => {
      process.env.ASSISTANT_OAUTH_REDIRECT_URIS = ALLOW
      await setAssistantFlag(true)
    })

    it('emits get_practice and list_practices, including a practiceSlug schema', async () => {
      const listed = await call({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
      expect(listed.status).toBe(200)
      const tools = listed.body.result.tools as {
        name: string
        description: string
        inputSchema: { properties?: { practiceSlug?: unknown } }
      }[]
      expect(tools.map((tool) => tool.name)).toEqual([
        'list_my_orgs',
        'get_my_account',
        'get_platform_status',
        'get_org_status',
        'get_security_events',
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
      const practice = tools.find((tool) => tool.name === 'get_practice')
      expect(practice?.inputSchema.properties?.practiceSlug).toEqual(expect.any(Object))
      expect(practice?.description).toContain('networks and stakeholders')
    })

    it('lists definitions and writes one assistant.mcp row', async () => {
      const audits = AppDataSource.getRepository(AuditLog)
      const before = await audits.count({
        where: { action: 'assistant.mcp', actorUserId: userId },
      })
      const listed = await call(
        toolCall(31, 'list_definitions', { kind: 'kpi', surface: 'vcp', query: 'close' }),
      )
      expect(listed.status).toBe(200)
      expect(listed.body.result.content).toEqual([])
      expect(listed.body.result.isError).toBe(false)
      const definitions = listed.body.result.structuredContent.definitions as { id: string }[]
      expect(definitions.some((item) => item.id === 'vcp.close-rate')).toBe(true)
      expect(await audits.count({ where: { action: 'assistant.mcp', actorUserId: userId } })).toBe(
        before + 1,
      )
      const row = await audits.findOne({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
      })
      expect(row?.details['mcpTool']).toBe('list_definitions')
      expect(row?.details['result']).toBeUndefined()
    })

    it('matches the home cookie profile when practiceSlug is omitted', async () => {
      const cookieHome = await agent.get('/api/org-profile')
      const homeTool = await call(toolCall(2, 'get_practice', {}))
      expect(homeTool.status).toBe(200)
      expect(homeTool.body.result.isError).toBe(false)
      expect(homeTool.body.result.content).toEqual([])
      expect(homeTool.body.result.structuredContent.practice).toEqual(
        asTool(cookieHome.status, cookieHome.body),
      )
    })

    it('matches a reachable non-home practice and not the home payload', async () => {
      const cookieHome = await agent.get('/api/org-profile')
      const cookieMember = await agent.get('/api/org-profile').set('X-Org-Context', member.slug)
      expect(cookieMember.status).toBe(200)
      const memberTool = await call(toolCall(3, 'get_practice', { practiceSlug: member.slug }))
      expect(memberTool.body.result.isError).toBe(false)
      expect(memberTool.body.result.structuredContent.practice).toEqual(
        withoutInternalIds(cookieMember.body),
      )
      expect(memberTool.body.result.structuredContent.practice).not.toEqual(cookieHome.body)
    })

    it('logs the lowercase target org for an upper-case practiceSlug', async () => {
      const cookieMember = await agent.get('/api/org-profile').set('X-Org-Context', member.slug)
      const upper = await call(
        toolCall(4, 'get_practice', { practiceSlug: member.slug.toUpperCase() }),
      )
      expect(upper.body.result.structuredContent.practice).toEqual(
        withoutInternalIds(cookieMember.body),
      )
      const audits = AppDataSource.getRepository(AuditLog)
      const upperAudit = await audits.findOne({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
      })
      expect(upperAudit?.effectiveOrgId).toBe(member.id)
      expect(upperAudit?.details).toMatchObject({ effectiveOrgSlug: member.slug })
      expect(JSON.stringify(upperAudit?.details ?? {})).not.toContain(member.slug.toUpperCase())
    })

    it('reaches a network the user can open in the web app', async () => {
      const cookieNetwork = await agent
        .get('/api/org-profile')
        .query({ ownerPracticeSlug: network.slug })
        .set('X-Org-Context', network.slug)
      expect(cookieNetwork.status).not.toBe(403)
      const networkTool = await call(toolCall(5, 'get_practice', { practiceSlug: network.slug }))
      expect(networkTool.body.result.isError).toBe(cookieNetwork.status !== 200)
      expect(networkTool.body.result.structuredContent.practice).toEqual(
        asTool(cookieNetwork.status, cookieNetwork.body),
      )
    })

    it('reaches a stakeholder target the user can open in the web app', async () => {
      const cookieStake = await agent.get('/api/org-profile').set('X-Org-Context', stakeholder.slug)
      expect(cookieStake.status).toBe(200)
      const stakeTool = await call(toolCall(6, 'get_practice', { practiceSlug: stakeholder.slug }))
      expect(stakeTool.body.result.structuredContent.practice).toEqual(
        withoutInternalIds(cookieStake.body),
      )
    })

    it('returns the same denial body for an unknown, unreachable, or platform slug', async () => {
      const unknown = await call(toolCall(7, 'get_practice', { practiceSlug: 'missingorg' }))
      const blocked = await call(toolCall(8, 'get_practice', { practiceSlug: unreachable.slug }))
      const platformSlug = await call(toolCall(9, 'get_practice', { practiceSlug: platform.slug }))
      for (const denied of [unknown, blocked, platformSlug]) {
        expect(denied.status).toBe(200)
        expect(denied.body.result.isError).toBe(true)
        expect(denied.body.result.content).toEqual([])
        expect(denied.body.result.structuredContent).toEqual(deniedBody)
        expect(Object.keys(denied.body.result.structuredContent as object).sort()).toEqual([
          'status',
          'type',
        ])
      }
    })

    it('writes one org-context denial and one assistant.mcp row per denied call', async () => {
      const audits = AppDataSource.getRepository(AuditLog)
      const mcpBefore = await audits.count({
        where: { action: 'assistant.mcp', actorUserId: userId },
      })
      const deniedBefore =
        (await audits.count({ where: { actorUserId: userId, action: 'ACCESS_DENIED' } })) +
        (await audits.count({ where: { actorUserId: userId, action: 'CROSS_ORG_DENIED' } }))
      await call(toolCall(7, 'get_practice', { practiceSlug: 'missingorg' }))
      await call(toolCall(8, 'get_practice', { practiceSlug: unreachable.slug }))
      await call(toolCall(9, 'get_practice', { practiceSlug: platform.slug }))
      expect(await audits.count({ where: { action: 'assistant.mcp', actorUserId: userId } })).toBe(
        mcpBefore + 3,
      )
      const deniedAfter =
        (await audits.count({ where: { actorUserId: userId, action: 'ACCESS_DENIED' } })) +
        (await audits.count({ where: { actorUserId: userId, action: 'CROSS_ORG_DENIED' } }))
      expect(deniedAfter).toBe(deniedBefore + 3)
      const mcpRows = await audits.find({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
        take: 3,
      })
      for (const row of mcpRows) {
        expect(row.details).toMatchObject({
          authMethod: 'oauth_bearer_assistant',
          mcpTool: 'get_practice',
          result: 'denied',
          effectiveOrgSlug: home.slug,
        })
        expect(row.effectiveOrgId).toBe(home.id)
        const text = JSON.stringify(row.details)
        expect(text).not.toContain('missingorg')
        expect(text).not.toContain(unreachable.slug)
        expect(text).not.toContain(platform.slug)
      }
    })

    it('keeps each mixed-batch entry on its own org', async () => {
      const audits = AppDataSource.getRepository(AuditLog)
      const cookieHome = await agent.get('/api/org-profile')
      const cookieMember = await agent.get('/api/org-profile').set('X-Org-Context', member.slug)
      const mcpBefore = await audits.count({
        where: { action: 'assistant.mcp', actorUserId: userId },
      })
      const mixed = await call([
        toolCall(10, 'get_practice', { practiceSlug: member.slug }),
        toolCall(11, 'get_practice', { practiceSlug: unreachable.slug }),
        toolCall(12, 'get_practice', {}),
      ])
      expect(mixed.status).toBe(200)
      expect(mixed.body[0].result.isError).toBe(false)
      expect(mixed.body[0].result.structuredContent.practice).toEqual(
        withoutInternalIds(cookieMember.body),
      )
      expect(mixed.body[1].result).toEqual({
        content: [],
        structuredContent: deniedBody,
        isError: true,
      })
      expect(mixed.body[2].result.isError).toBe(false)
      expect(mixed.body[2].result.structuredContent.practice).toEqual(
        asTool(cookieHome.status, cookieHome.body),
      )
      expect(await audits.count({ where: { action: 'assistant.mcp', actorUserId: userId } })).toBe(
        mcpBefore + 3,
      )
      const mixedRows = await audits.find({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
        take: 3,
      })
      expect(
        mixedRows.map((row) => ({
          orgId: row.effectiveOrgId,
          slug: row.details['effectiveOrgSlug'],
          result: row.details['result'] ?? null,
        })),
      ).toEqual(
        expect.arrayContaining([
          { orgId: member.id, slug: member.slug, result: null },
          { orgId: home.id, slug: home.slug, result: 'denied' },
          { orgId: home.id, slug: home.slug, result: null },
        ]),
      )
    })

    it('projects list_practices to slug and name', async () => {
      const cookieList = await agent.get('/api/ops-scope/practices')
      expect(cookieList.status).toBe(200)
      const listTool = await call(toolCall(13, 'list_practices', {}))
      expect(listTool.body.result.isError).toBe(false)
      expect(listTool.body.result.content).toEqual([])
      expect(listTool.body.result.structuredContent).toEqual(project(cookieList.body))
      expect(Object.keys(listTool.body.result.structuredContent.practices[0] ?? {}).sort()).toEqual(
        ['name', 'slug'],
      )
    })

    it('keeps list_practices on the home scope after a switched get_practice', async () => {
      const cookieList = await agent.get('/api/ops-scope/practices')
      await call(toolCall(3, 'get_practice', { practiceSlug: member.slug }))
      const listAgain = await call(toolCall(14, 'list_practices', {}))
      expect(listAgain.body.result.structuredContent).toEqual(project(cookieList.body))
    })

    it('ignores an impersonation cookie sent with the bearer token', async () => {
      const cookieHome = await agent.get('/api/org-profile')
      const opDomain = `${generateSlug()}.opswitch.test`
      const opEmail = `op@${opDomain}`
      const opSub = `sub-${generateSlug()}`
      await seedUser(AppDataSource, {
        orgId: platform.id,
        email: opEmail,
        isAdmin: true,
        cognitoSub: opSub,
      })
      await seedAuthDomain(AppDataSource, {
        orgId: platform.id,
        domain: opDomain,
        providerType: 'cognito_native',
        syncStatus: 'active',
      })
      const opAgent = request.agent(app)
      await loginWithMockJwtCallback(opAgent, {
        app,
        email: opEmail,
        idTokenSigningKey: signingKey,
        exchangeAuthorizationCode,
        cognitoSub: opSub,
      })
      const impersonation = await opAgent
        .post('/api/me/impersonate')
        .send({ userId: impersonatedId })
      expect(impersonation.status).toBe(204)
      const bearerWithCookie = await opAgent
        .post('/mcp')
        .set('Authorization', `Bearer ${access}`)
        .send(toolCall(15, 'get_practice', {}))
      expect(bearerWithCookie.status).toBe(200)
      expect(bearerWithCookie.body.result.structuredContent.practice).toEqual(
        asTool(cookieHome.status, cookieHome.body),
      )
      const impersonatedAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
      })
      expect(impersonatedAudit?.actingAsUserId).toBeNull()
      expect(impersonatedAudit?.effectiveOrgId).toBe(home.id)
    })

    it('lists memberships and acts as a chosen org, and denies a slug that is not a membership', async () => {
      const other = await seedOrg(AppDataSource, { name: 'Second practice', type: 2 })
      await AppDataSource.getRepository(UserOrgMembership).save({
        userId,
        orgId: other.id,
        isAdmin: true,
        isProvider: false,
        nonclinicalScope: NONCLINICAL_SCOPE_BY_KEY.get('practice')!.code,
        deactivatedAt: null,
      })
      const listed = await call(toolCall(40, 'list_my_orgs', {}))
      expect(listed.body.result.isError).toBe(false)
      const orgs = listed.body.result.structuredContent.orgs as {
        slug: string
        name: string
        roleLabel: string
        isDefault: boolean
      }[]
      expect(orgs.map((org) => org.slug).sort()).toEqual([home.slug, other.slug].sort())
      expect(orgs.filter((org) => org.isDefault)).toEqual([
        expect.objectContaining({ slug: home.slug, isDefault: true }),
      ])
      expect(JSON.stringify(orgs)).not.toContain('orgId')
      const acted = await call(toolCall(41, 'list_practices', { orgSlug: other.slug }))
      expect(acted.body.result.isError).toBe(false)
      const actedAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
      })
      expect(actedAudit?.actorOrgId).toBe(other.id)
      expect(actedAudit?.effectiveOrgId).toBe(other.id)
      expect(actedAudit?.details).toMatchObject({
        actingOrgSource: 'chosen',
        mcpTool: 'list_practices',
      })
      const denied = await call(toolCall(42, 'list_practices', { orgSlug: unreachable.slug }))
      expect(denied.body.result.isError).toBe(true)
      expect(denied.body.result.structuredContent).toEqual(deniedBody)
      const deniedAudit = await AppDataSource.getRepository(AuditLog).findOne({
        where: { action: 'assistant.mcp', actorUserId: userId },
        order: { id: 'DESC' },
      })
      expect(deniedAudit?.actorOrgId).toBe(home.id)
      expect(deniedAudit?.details).toMatchObject({
        actingOrgSource: 'default',
        result: 'denied',
        mcpTool: 'list_practices',
      })
      expect(JSON.stringify(deniedAudit?.details)).not.toContain(unreachable.slug)
    })

    it('rejects an empty or repeated X-Org-Context and does not charge a per-user slot', async () => {
      const userKey = `asst:user:mcp:${userId}`
      const headerIp = '203.0.113.77'
      const ipKey = `asst:ip:mcp:${headerIp}`
      await AppDataSource.getRepository(RateLimitHit).delete({ limitKey: ipKey })
      const userBeforeHeader = await limitHits(userKey)
      const header = await request(app)
        .post('/mcp')
        .set('Authorization', `Bearer ${access}`)
        .set('X-Forwarded-For', headerIp)
        .set('X-Org-Context', '')
        .send(toolCall(16, 'get_practice', { practiceSlug: member.slug }))
      expect(header.status).toBe(400)
      expect(header.body.error).toEqual({
        code: -32600,
        message: 'X-Org-Context not supported on /mcp; use orgSlug or practiceSlug',
      })
      expect(await limitHits(ipKey)).toBe(1)
      expect(await limitHits(userKey)).toBe(userBeforeHeader)
      const repeated = await request(app)
        .post('/mcp')
        .set('Authorization', `Bearer ${access}`)
        .set('X-Org-Context', ['a', 'b'])
        .send([toolCall(17, 'get_practice', {})])
      expect(repeated.status).toBe(400)
      expect(repeated.body.error.code).toBe(-32600)
    })

    it('charges one slot for one get_practice', async () => {
      const userKey = `asst:user:mcp:${userId}`
      await setLimitHits(userKey, 0)
      const one = await call(toolCall(18, 'get_practice', {}))
      expect(one.body.result.isError).toBe(false)
      expect(await limitHits(userKey)).toBe(1)
    })

    it('charges a malformed slug and a list_practices argument without an assistant.mcp row', async () => {
      const audits = AppDataSource.getRepository(AuditLog)
      const userKey = `asst:user:mcp:${userId}`
      const mcpBefore = await audits.count({
        where: { action: 'assistant.mcp', actorUserId: userId },
      })
      await setLimitHits(userKey, 0)
      const badArgs = await call(toolCall(19, 'get_practice', { practiceSlug: 'has space' }))
      expect(badArgs.body.result.isError).toBe(true)
      expect(await limitHits(userKey)).toBe(1)
      await setLimitHits(userKey, 0)
      const badList = await call(toolCall(20, 'list_practices', { practiceSlug: member.slug }))
      expect(badList.body.result.isError).toBe(true)
      expect(badList.body.result.structuredContent.error).toBe(
        'list_practices only accepts orgSlug',
      )
      expect(await limitHits(userKey)).toBe(1)
      expect(await audits.count({ where: { action: 'assistant.mcp', actorUserId: userId } })).toBe(
        mcpBefore,
      )
    })

    it('charges one slot for a batch of unknown tool names', async () => {
      const userKey = `asst:user:mcp:${userId}`
      await setLimitHits(userKey, 0)
      const unknownBatch = await call([
        toolCall(21, 'not_a_tool', {}),
        toolCall(22, 'also_missing', {}),
      ])
      expect(unknownBatch.status).toBe(200)
      expect(await limitHits(userKey)).toBe(1)
    })

    it('charges one slot for initialize and one more for tools/list', async () => {
      const userKey = `asst:user:mcp:${userId}`
      await setLimitHits(userKey, 0)
      expect((await call({ jsonrpc: '2.0', id: 23, method: 'initialize' })).status).toBe(200)
      expect(await limitHits(userKey)).toBe(1)
      await setLimitHits(userKey, 1)
      expect((await call({ jsonrpc: '2.0', id: 24, method: 'tools/list' })).status).toBe(200)
      expect(await limitHits(userKey)).toBe(2)
    })

    it('runs the first known call when one slot remains and throttles the rest', async () => {
      const userKey = `asst:user:mcp:${userId}`
      const ceiling = assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE)
      await setLimitHits(userKey, ceiling - 1)
      try {
        const partial = await call([
          toolCall(25, 'get_practice', {}),
          toolCall(26, 'get_practice', { practiceSlug: member.slug }),
          toolCall(27, 'list_practices', {}),
        ])
        expect(partial.status).toBe(200)
        expect(partial.body[0].result.isError).toBe(false)
        expect(partial.body[1].error.code).toBe(-32000)
        expect(partial.body[2].error.code).toBe(-32000)
      } finally {
        await setLimitHits(userKey, 0)
      }
    })

    it('returns 429 when the floor slot is missing and -32000 for a known call', async () => {
      const userKey = `asst:user:mcp:${userId}`
      const ceiling = assistantLimit(ASSISTANT_MCP_USER_PER_MINUTE)
      await setLimitHits(userKey, ceiling)
      try {
        const floor = await call({ jsonrpc: '2.0', id: 28, method: 'initialize' })
        expect(floor.status).toBe(429)
        expect(floor.body.type).toBe('/problems/rate-limited')
        const throttled = await call(toolCall(29, 'get_practice', {}))
        expect(throttled.status).toBe(200)
        expect(throttled.body.error.code).toBe(-32000)
      } finally {
        await setLimitHits(userKey, 0)
      }
    })

    it('returns 401 on list_practices and get_practice after the grant is revoked', async () => {
      const revoked = await request(app)
        .post('/assistant/oauth/revoke')
        .type('form')
        .send({ token: refresh })
      expect(revoked.status).toBe(200)
      expect((await call(toolCall(30, 'list_practices', {}))).status).toBe(401)
      expect((await call(toolCall(31, 'get_practice', { practiceSlug: member.slug }))).status).toBe(
        401,
      )
      await issueAssistantGrant()
    })
  })

  it('leaves a newer generation active when revoke or ciphertext rotation still holds the old one', async () => {
    const org = await seedOrg(AppDataSource, { name: 'Generation practice', type: 2 })
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `gen@${generateSlug()}.test`,
      isAdmin: true,
    })
    const cipher = {
      async encrypt(_purpose: string, subject: string, plaintext: string) {
        return `${subject}:${plaintext}`
      },
      async decrypt(_purpose: string, subject: string, ciphertext: string) {
        const prefix = `${subject}:`
        if (!ciphertext.startsWith(prefix)) throw new Error('cipher subject')
        return ciphertext.slice(prefix.length)
      },
    }
    const uow = new TypeOrmAssistantUnitOfWork(AppDataSource)
    const clientId = `client-${generateSlug()}`
    const service = new AssistantGrantService(uow, cipher, async () => undefined)
    const input = {
      userId: user.id,
      actorOrgId: org.id,
      oauthClientId: clientId,
      cognitoUsername: 'ada',
      cognitoOriginJti: 'origin-old',
    }
    const first = await service.installOn(uow.grants, { ...input, cognitoRefresh: 'old-refresh' })
    const stale = await uow.grants.findById(first.grant.id)
    if (stale == null) throw new Error('missing first grant')
    const replaced = await service.installOn(uow.grants, {
      ...input,
      cognitoRefresh: 'new-refresh',
      cognitoOriginJti: 'origin-new',
    })
    expect(await uow.grants.revokeActive(stale.id, stale.generation, new Date())).toBeNull()
    expect(await uow.grants.setActiveCiphertext(stale.id, stale.generation, 'stale-cipher')).toBe(
      false,
    )
    const row = await uow.grants.findById(replaced.grant.id)
    expect(row?.status).toBe('active')
    expect(row?.generation).toBe(stale.generation + 1)
    expect(await service.readCognitoRefresh(row!)).toBe('new-refresh')
    await service.noteRotatedCognitoRefresh(stale, 'rotated-old')
    await service.revokeRow(stale, org.id, 'disconnect', silentAssistantAudit)
    const afterService = await uow.grants.findById(replaced.grant.id)
    expect(afterService?.status).toBe('active')
    expect(afterService?.generation).toBe(stale.generation + 1)
    expect(await service.readCognitoRefresh(afterService!)).toBe('new-refresh')
  })
})
