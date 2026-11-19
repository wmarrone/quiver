import request from 'supertest'
import { SignJWT } from 'jose'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { generateSlug } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { buildCognitoIssuerIdToken } from '../../../apps/api/src/services/cognito/tokenVerifier'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { User } from '../../../apps/api/src/entities/User'
import { createIntegrationApp } from '../helpers/createIntegrationApp'
import { applyIntegrationAuthEnv } from '../helpers/integrationEnv'
import { seedAuthDomain, seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'

const { exchangeAuthorizationCode } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
}))

vi.mock('../../../apps/api/src/services/auth/tokenExchange', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../../apps/api/src/services/auth/tokenExchange')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    exchangeAuthorizationCode,
  }
})

describeDb('integration: auth flow (initiate → callback → session)', () => {
  let systemOrgId: number

  beforeEach(async () => {
    applyIntegrationAuthEnv()
    vi.mocked(exchangeAuthorizationCode).mockReset()
    const sys = await seedOrg(AppDataSource, { name: 'Audit system', type: 0 })
    systemOrgId = sys.id
    process.env.AUTH_SYSTEM_AUDIT_ORG_ID = String(systemOrgId)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.clearAllMocks()
  })

  it('cognito_native: initiate returns managed-login URL without identity_provider; callback sets session; session returns principal; cognito_sub linked', async () => {
    const domain = `${generateSlug()}.test`
    const email = `alice@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Practice', type: 2 })
    await seedUser(AppDataSource, { orgId: org.id, email, cognitoSub: null })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const agent = request.agent(app)

    const init = await agent
      .post('/auth/initiate')
      .send({ email, next: 'https://app.example.com/home' })
      .expect(200)
    const redirectUrl = init.body.redirectUrl as string | null
    expect(redirectUrl).toBeTruthy()
    expect(redirectUrl).toContain('/oauth2/authorize')
    expect(redirectUrl).not.toMatch(/identity_provider=/)
    expect(new URL(redirectUrl!).searchParams.get('login_hint')).toBe(email)

    const region = process.env.AWS_REGION ?? 'us-east-2'
    const pool = process.env.COGNITO_USER_POOL_ID!
    const clientId = process.env.COGNITO_APP_CLIENT_ID!
    const issuer = buildCognitoIssuerIdToken(region, pool)
    const idToken = await new SignJWT({
      token_use: 'id',
      sub: `cog-sub-${generateSlug()}`,
      email,
      'cognito:username': `user-${generateSlug()}`,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(idTokenSigningKey)

    vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
      idToken,
      accessToken: 'at',
      refreshToken: 'rt',
    })

    const stateMatch = redirectUrl!.match(/state=([^&]+)/)
    expect(stateMatch).toBeTruthy()
    const state = decodeURIComponent(stateMatch![1]!)
    const cb = await agent.get('/auth/callback').query({ code: 'c1', state }).expect(302)
    expect(cb.headers.location).toContain('app.example.com')
    const sess = await agent.get('/auth/session').expect(200)
    expect(sess.body.principal.email).toBe(email)

    const u = await AppDataSource.getRepository(User).findOne({ where: { email } })
    expect(u?.cognitoSub).toBeTruthy()
  })

  it('federated auth_domain: initiate URL includes identity_provider when cognitoIdpName is set', async () => {
    const domain = `${generateSlug()}.fed.test`
    const email = `bob@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Fed org', type: 2 })
    await seedUser(AppDataSource, { orgId: org.id, email })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'google_workspace',
      syncStatus: 'active',
      cognitoIdpName: 'GoogleWorkspace',
      providerConfig: {},
    })

    const { app } = await createIntegrationApp(AppDataSource)
    const res = await request(app).post('/auth/initiate').send({ email }).expect(200)
    const redirectUrl = res.body.redirectUrl as string
    expect(redirectUrl).toContain('identity_provider=GoogleWorkspace')
  })

  it('deactivated user: callback redirects with auth_error=deactivated', async () => {
    const domain = `${generateSlug()}.deact.test`
    const email = `carol@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Deact org', type: 2 })
    await seedUser(AppDataSource, {
      orgId: org.id,
      email,
      deactivatedAt: new Date(),
    })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const region = process.env.AWS_REGION ?? 'us-east-2'
    const pool = process.env.COGNITO_USER_POOL_ID!
    const clientId = process.env.COGNITO_APP_CLIENT_ID!
    const issuer = buildCognitoIssuerIdToken(region, pool)
    const idToken = await new SignJWT({
      token_use: 'id',
      sub: `sub-${generateSlug()}`,
      email,
      'cognito:username': 'u1',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(idTokenSigningKey)
    vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
      idToken,
      accessToken: 'at',
      refreshToken: 'rt',
    })

    const init = await request(app).post('/auth/initiate').send({ email }).expect(200)
    const redirectUrl = init.body.redirectUrl as string
    const stateMatch = redirectUrl.match(/state=([^&]+)/)!
    const state = decodeURIComponent(stateMatch[1]!)
    const cb = await request(app).get('/auth/callback').query({ code: 'c1', state }).expect(302)
    expect(cb.headers.location).toMatch(/auth_error=deactivated/)

    const audits = await AppDataSource.getRepository(AuditLog).find({
      order: { id: 'DESC' },
      take: 40,
    })
    expect(audits.some((a) => a.action === 'LOGIN_REJECTED_DEACTIVATED')).toBe(true)
  })

  it('unsafe next in signed state is replaced with SPA default on callback redirect', async () => {
    const domain = `${generateSlug()}.next.test`
    const email = `dave@${domain}`
    const org = await seedOrg(AppDataSource, { name: 'Next org', type: 2 })
    await seedUser(AppDataSource, { orgId: org.id, email })
    await seedAuthDomain(AppDataSource, {
      orgId: org.id,
      domain,
      providerType: 'cognito_native',
      syncStatus: 'active',
    })

    const { app, idTokenSigningKey } = await createIntegrationApp(AppDataSource)
    const init = await request(app)
      .post('/auth/initiate')
      .send({ email, next: 'https://evil.com/phish' })
      .expect(200)
    const redirectUrl = init.body.redirectUrl as string
    const stateMatch = redirectUrl.match(/state=([^&]+)/)!
    const state = decodeURIComponent(stateMatch[1]!)

    const region = process.env.AWS_REGION ?? 'us-east-2'
    const pool = process.env.COGNITO_USER_POOL_ID!
    const clientId = process.env.COGNITO_APP_CLIENT_ID!
    const issuer = buildCognitoIssuerIdToken(region, pool)
    const idToken = await new SignJWT({
      token_use: 'id',
      sub: `sub-${generateSlug()}`,
      email,
      'cognito:username': 'u2',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'int-k1' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(idTokenSigningKey)
    vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
      idToken,
      accessToken: 'at',
      refreshToken: 'rt',
    })

    const cb = await request(app).get('/auth/callback').query({ code: 'c1', state }).expect(302)
    const loc = cb.headers.location ?? ''
    expect(loc.includes('evil.com')).toBe(false)
    expect(loc).toMatch(/app\.example\.com/)
  })
})
