import express from 'express'
import { describe, expect, it, vi, beforeAll } from 'vitest'
import request from 'supertest'
import { createAuthRouter } from '../../routes/auth'
import { createSignedOAuthState } from '../../services/auth/oauthState'
import { AuthDomain } from '../../entities/AuthDomain'
import type { DataSource, EntityTarget } from 'typeorm'
import type { CognitoIdTokenVerifier } from '../../services/cognito/tokenVerifier'

const passThrough = (_a: express.Request, _b: express.Response, next: express.NextFunction) =>
  next()

vi.mock('../../middleware/authRateLimit', () => ({
  createAuthInitiateRateLimitByIp: () => passThrough,
  createAuthInitiateRateLimitByEmail: () => passThrough,
}))

vi.mock('../../middleware/authOtpRateLimit', () => ({
  createAuthOtpStartRateLimitByIp: () => passThrough,
  createAuthOtpStartRateLimitByEmail: () => passThrough,
  createAuthOtpVerifyRateLimitByIp: () => passThrough,
}))

function makeDataSource(overrides: { auth: AuthDomain | null }): DataSource {
  return {
    getRepository: (entity: EntityTarget<object>) => {
      if (entity === AuthDomain) {
        return {
          findOne: async () => overrides.auth,
        }
      }
      return { findOne: async () => null, insert: async () => ({}) as never }
    },
  } as unknown as DataSource
}

function makeAuthDomain(
  partial: Partial<AuthDomain> & {
    domain: string
    cognitoIdpName: string | null
    providerType: string
  },
): AuthDomain {
  const ad = new AuthDomain()
  ad.id = 1
  ad.slug = 'ad-test'
  ad.orgId = 1
  ad.domain = partial.domain
  ad.providerType = partial.providerType
  ad.cognitoIdpName = partial.cognitoIdpName
  ad.providerConfig = partial.providerConfig ?? {}
  ad.deactivatedAt = null
  ad.syncStatus = 'active'
  ad.verificationToken = null
  ad.verifiedAt = null
  ad.allowJitProvisioning = partial.allowJitProvisioning ?? false
  ad.emailOtpLoginEnabled = partial.emailOtpLoginEnabled ?? false
  return ad
}

describe('createAuthRouter', () => {
  beforeAll(() => {
    process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.auth.us-east-2.amazoncognito.com'
    process.env.COGNITO_USER_POOL_ID = 'us-east-2_xxxx'
    process.env.COGNITO_APP_CLIENT_ID = 'testclientid'
    process.env.API_PUBLIC_BASE_URL = 'http://127.0.0.1:3000'
  })

  it('POST /initiate / known domain includes cognito managed login and idp', async () => {
    const ad = makeAuthDomain({
      domain: 'acme.com',
      providerType: 'google_workspace',
      cognitoIdpName: 'Google',
    })
    const app = express()
    app.use(express.json())
    const stubVerifier = {} as CognitoIdTokenVerifier
    app.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: ad }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: stubVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const res = await request(app)
      .post('/auth/initiate')
      .send({ email: 'u@acme.com', next: 'https://app.example.com/after' })
    expect(res.status).toBe(200)
    expect(typeof res.body?.redirectUrl).toBe('string')
    const u = new URL(res.body.redirectUrl as string)
    expect(u.pathname.endsWith('/oauth2/authorize')).toBe(true)
    expect(u.searchParams.get('login_hint')).toBe('u@acme.com')
    expect(u.searchParams.get('prompt')).toBe('login')
    expect(u.searchParams.get('identity_provider')).toBe('Google')
  })

  it('POST /initiate / cognito_native with email OTP includes signInOptions', async () => {
    const ad = makeAuthDomain({
      domain: 'native.com',
      providerType: 'cognito_native',
      cognitoIdpName: null,
    })
    ad.emailOtpLoginEnabled = true
    const app = express()
    app.use(express.json())
    app.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: ad }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const res = await request(app)
      .post('/auth/initiate')
      .send({ email: 'u@native.com', next: 'https://app.example.com/' })
    expect(res.status).toBe(200)
    expect(res.body.signInOptions).toEqual({ emailOtp: true, cognitoHosted: true })
  })

  it('POST /initiate / impersonation-only example.com subdomain returns { redirectUrl: null }', async () => {
    const ad = makeAuthDomain({
      domain: 'clinic.example.com',
      providerType: 'cognito_native',
      cognitoIdpName: null,
    })
    const app = express()
    app.use(express.json())
    app.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: ad }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const res = await request(app)
      .post('/auth/initiate')
      .send({ email: 'u@clinic.example.com', next: 'https://app.example.com/' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ redirectUrl: null })
  })

  it('POST /initiate / unknown email domain returns { redirectUrl: null } with same shape', async () => {
    const app = express()
    app.use(express.json())
    app.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: null }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const res = await request(app).post('/auth/initiate').send({ email: 'nope@nowhere.invalid' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ redirectUrl: null })
  })

  it('GET /callback / missing code redirects with auth_error=missing_code', async () => {
    const app = express()
    app.use(express.json())
    app.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: null }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const state = createSignedOAuthState('https://app.example.com/', '0'.repeat(32))
    const res = await request(app).get(`/auth/callback?state=${encodeURIComponent(state)}`)
    expect(res.status).toBe(302)
    expect(res.headers.location).toMatch(/auth_error=missing_code/)
  })

  it('POST /initiate: hit vs miss wall time delta stays within 150ms (100 trials, with jitter)', async () => {
    const ad = makeAuthDomain({
      domain: 'acme.com',
      providerType: 'google_workspace',
      cognitoIdpName: 'Google',
    })
    const hitApp = express()
    hitApp.use(express.json())
    hitApp.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: ad }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const missApp = express()
    missApp.use(express.json())
    missApp.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: null }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const deltas: number[] = []
    for (let i = 0; i < 100; i += 1) {
      const t0 = performance.now()
      await request(hitApp)
        .post('/auth/initiate')
        .send({ email: `h${i}@acme.com` })
      const hit = performance.now() - t0
      const t1 = performance.now()
      await request(missApp).post('/auth/initiate').send({ email: 'x@other.invalid' })
      const miss = performance.now() - t1
      deltas.push(Math.abs(hit - miss))
    }
    expect(Math.max(...deltas)).toBeLessThan(150)
  }, 120_000)

  it('GET /session returns 401 when unauthenticated', async () => {
    const app = express()
    app.use(express.json())
    app.use(
      '/auth',
      createAuthRouter({
        dataSource: makeDataSource({ auth: null }),
        stateSigningSecret: '0'.repeat(32),
        refreshTokenEncryptionKey: Buffer.alloc(32, 1),
        idTokenVerifier: {} as CognitoIdTokenVerifier,
        cognitoAppClient: { clientId: 'c', clientSecret: null },
        callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
        spaBaseUrl: 'https://app.example.com',
      }),
    )
    const res = await request(app).get('/auth/session')
    expect(res.status).toBe(401)
  })
})
