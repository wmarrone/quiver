import request from 'supertest'
import type { Express } from 'express'
import { SignJWT, type KeyLike } from 'jose'
import type { Mock } from 'vitest'
import { expect } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { Org } from '../../../apps/api/src/entities/Org'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { pkceS256Challenge } from '../../../apps/api/src/services/assistant/assistantCrypto'
import { buildCognitoIssuerIdToken } from '../../../apps/api/src/services/cognito/tokenVerifier'
import { seedAuthDomain, seedNetworkIwmsAssignments, seedUser } from '../seed'
import { setAssistantSetting } from './assistantSettings'
import { INTEGRATION_ASSISTANT_CLIENT_ID } from './createIntegrationApp'
import { loginWithMockJwtCallback } from './sessionLogin'

export const ASSISTANT_REDIRECT = 'https://connector.example/cb'
export const ASSISTANT_REDIRECT_ALLOW = `${ASSISTANT_REDIRECT}|Example Connector`

/** The `tokenExchange` mocks a test file hoists with `vi.mock`. */
export type TokenExchangeMocks = {
  exchangeAuthorizationCode: Mock
  refreshWithRefreshToken: Mock
}

export type ConnectedAssistant = {
  access: string
  agent: ReturnType<typeof request.agent>
  userId: number
}

function issuer(): string {
  return buildCognitoIssuerIdToken(
    process.env.AWS_REGION ?? 'us-east-2',
    process.env.COGNITO_USER_POOL_ID!,
  )
}

/** Call only while holding `holdAssistantSettings`. */
export async function setAssistantFlag(on: boolean): Promise<void> {
  delete process.env.PLATFORM_ASSISTANT_MCP
  await setAssistantSetting('platform.assistant_mcp', on)
}

async function writeSwitchOn(): Promise<boolean> {
  if (process.env.PLATFORM_ASSISTANT_MCP_WRITE !== undefined) return false
  const row = await AppDataSource.getRepository(PlatformSetting).findOne({
    where: { settingKey: 'platform.assistant_mcp_write' },
  })
  return row?.valueJson === true
}

export async function signAssistantAccess(
  key: KeyLike,
  claims: { sub: string; originJti: string; username: string; scope?: string },
): Promise<string> {
  return new SignJWT({
    token_use: 'access',
    client_id: INTEGRATION_ASSISTANT_CLIENT_ID,
    scope: claims.scope ?? 'openid quiver/api.read',
    username: claims.username,
    origin_jti: claims.originJti,
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setSubject(claims.sub)
    .setIssuer(issuer())
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key)
}

async function signId(key: KeyLike, sub: string, email: string, nonce: string) {
  return new SignJWT({ token_use: 'id', sub, email, nonce, 'cognito:username': `user-${sub}` })
    .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
    .setIssuer(issuer())
    .setAudience(INTEGRATION_ASSISTANT_CLIENT_ID)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key)
}

function hidden(html: string, name: string): string {
  const match = html.match(new RegExp(`name="${name}" value="([^"]+)"`))
  if (match == null) throw new Error(`missing ${name}`)
  return match[1]!
}

/**
 * Seeds a user in `orgId` (an admin unless `admin` is false), signs them in,
 * and runs authorize, consent and token for the assistant connector. Returns
 * the connector's access token. `write` ticks the write box at consent; the
 * caller turns `platform.assistant_mcp_write` on first and owns restoring it.
 */
export async function connectAssistant(
  app: Express,
  signingKey: KeyLike,
  mocks: TokenExchangeMocks,
  orgId: number,
  email: string,
  options?: { write?: boolean; admin?: boolean; assignIwms?: boolean },
): Promise<ConnectedAssistant> {
  const write = options?.write === true
  if (write && !(await writeSwitchOn())) {
    throw new Error('connectAssistant({ write: true }) needs platform.assistant_mcp_write on')
  }
  const domain = email.slice(email.indexOf('@') + 1)
  const sub = `sub-${generateSlug()}`
  const user = await seedUser(AppDataSource, {
    orgId,
    email,
    isAdmin: options?.admin ?? true,
    cognitoSub: sub,
  })
  if (options?.assignIwms !== false) {
    const org = await AppDataSource.getRepository(Org).findOneBy({ id: orgId })
    const networkCode = ORG_TYPE_BY_KEY.get('network')!.code
    if (org != null && org.type === networkCode && !org.isPracticeGroup) {
      await seedNetworkIwmsAssignments(AppDataSource, user.id, orgId)
    }
  }
  await seedAuthDomain(AppDataSource, {
    orgId,
    domain,
    providerType: 'cognito_native',
    syncStatus: 'active',
  })
  const scope = write ? 'openid quiver/api.read quiver/api.write' : 'openid quiver/api.read'
  const originJti = `origin-${generateSlug()}`
  const username = `user-${sub}`
  const claims = { sub, originJti, username, scope }
  mocks.refreshWithRefreshToken.mockImplementation(async () => ({
    idToken: 'id',
    accessToken: await signAssistantAccess(signingKey, claims),
    refreshToken: 'cog-rotated',
  }))
  const agent = request.agent(app)
  await loginWithMockJwtCallback(agent, {
    app,
    email,
    idTokenSigningKey: signingKey,
    exchangeAuthorizationCode: mocks.exchangeAuthorizationCode,
    cognitoSub: sub,
    cognitoUsername: username,
  })
  const verifier = `verifier-${generateSlug()}-0123456789`
  const authorize = await request(app)
    .get('/auth/assistant/authorize')
    .query({
      response_type: 'code',
      redirect_uri: ASSISTANT_REDIRECT,
      code_challenge: pkceS256Challenge(verifier),
      code_challenge_method: 'S256',
      scope,
      state: generateSlug(),
    })
  const authorizeUrl = new URL(authorize.headers.location as string)
  mocks.exchangeAuthorizationCode.mockResolvedValueOnce({
    idToken: await signId(signingKey, sub, email, authorizeUrl.searchParams.get('nonce')!),
    accessToken: await signAssistantAccess(signingKey, claims),
    refreshToken: `cog-${generateSlug()}`,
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
      ...(write ? { write: '1' } : {}),
    })
  const code = new URL(approved.headers.location as string).searchParams.get('code')
  const token = await request(app).post('/assistant/oauth/token').type('form').send({
    grant_type: 'authorization_code',
    code,
    redirect_uri: ASSISTANT_REDIRECT,
    code_verifier: verifier,
  })
  expect(token.status).toBe(200)
  return { access: token.body.access_token as string, agent, userId: user.id }
}
