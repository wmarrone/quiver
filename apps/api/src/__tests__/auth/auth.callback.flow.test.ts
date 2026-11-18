import cookieParser from 'cookie-parser'
import express, { type RequestHandler } from 'express'
import { type JWK, exportJWK, generateKeyPair, importJWK, type KeyLike, SignJWT } from 'jose'
import passport from 'passport'
import request from 'supertest'
import session from 'express-session'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { createAuthRouter } from '../../routes/auth'
import { createSignedOAuthState } from '../../services/auth/oauthState'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { AuthDomain } from '../../entities/AuthDomain'
import { AuditLog } from '../../entities/AuditLog'
import { appendOnlyAuditLogGuards } from '../../repositories/auditLogRepository'
import {
  CognitoIdTokenVerifier,
  buildCognitoIssuerIdToken,
  verifyCognitoIdToken,
} from '../../services/cognito/tokenVerifier'

const { exchangeAuthorizationCode, revokeRefreshToken } = vi.hoisted(() => ({
  exchangeAuthorizationCode: vi.fn(),
  revokeRefreshToken: vi.fn(),
}))

vi.mock('../../services/auth/tokenExchange', async (importOriginal) => {
  // eslint-disable-next-line @typescript-eslint/consistent-type-imports -- vitest importOriginal typing
  const actual = await importOriginal<typeof import('../../services/auth/tokenExchange')>()
  return {
    ...actual,
    exchangeAuthorizationCode,
    revokeRefreshToken,
  }
})

const region = 'us-east-2'
let pubJwk: JWK
let jwks: { keys: JWK[] }
let getSigningKey: () => Promise<KeyLike>
let idToken: string
const auditLog: unknown[] = []
const revoked: string[] = []

const userHolder: { u: User } = { u: new User() }

function makeDataSource(u: User, audit: unknown[]): DataSource {
  const org = { id: u.orgId, slug: 'acme', name: 'Acme', type: 0, deactivatedAt: null } as Org
  u.org = org
  const membershipRow = {
    userId: u.id,
    orgId: u.orgId,
    isAdmin: u.isAdmin,
    isProvider: u.isProvider ?? false,
    deactivatedAt: null,
  }
  return {
    getRepository: (e: EntityTarget<object>) => {
      if (e === User) {
        return {
          findOne: async (opts: {
            where: { email?: string; id?: number }
            relations?: string[]
          }) => {
            if (opts?.where?.email && opts.where.email === u.email) {
              return u
            }
            if (opts?.where?.id === u.id) {
              return u
            }
            return null
          },
          update: async () => ({}) as never,
          save: async (row: User) => {
            Object.assign(u, row)
            return u
          },
        }
      }
      if (e === AuthDomain) {
        return { findOne: async () => null }
      }
      if (e === AuditLog) {
        return {
          extend: () => ({
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            insert: async (r: any) => {
              audit.push(r)
              return {} as never
            },
            ...appendOnlyAuditLogGuards,
          }),
        }
      }
      if (e === Org) {
        return {
          findOne: async (opts: {
            where: { id?: number; slug?: string; deactivatedAt?: null }
          }) => {
            if (opts?.where?.id === u.orgId || opts?.where?.slug === org.slug) {
              return org
            }
            return null
          },
        }
      }
      if (e === UserOrgMembership) {
        return {
          findOne: async () => membershipRow,
          createQueryBuilder: () => {
            const row = {
              orgId: org.id,
              orgSlug: org.slug,
              orgName: org.name,
              orgType: org.type,
              isAdmin: membershipRow.isAdmin,
              isProvider: membershipRow.isProvider,
            }
            const qb: Record<string, unknown> = {}
            const chain = () => qb
            for (const method of [
              'innerJoin',
              'select',
              'addSelect',
              'where',
              'andWhere',
              'orderBy',
              'leftJoin',
            ]) {
              qb[method] = chain
            }
            qb.getRawMany = async () => [row]
            qb.getRawOne = async () => row
            return qb
          },
          count: async () => 1,
        }
      }
      // OrgRelationship (and any other repo) reached by resolveOpsScope: no edges.
      return { findOne: async () => null, find: async () => [] }
    },
  } as unknown as DataSource
}

function withPassportAndSession(router: express.Router) {
  const app = express()
  app.set('trust proxy', true)
  app.use(cookieParser())
  app.use(
    session({
      name: 'quiver.sid',
      secret: '0'.repeat(32),
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, secure: false, sameSite: 'lax', path: '/' },
    }) as RequestHandler,
  )
  app.use(passport.initialize() as RequestHandler)
  app.use(passport.session() as RequestHandler)
  app.use(express.json())
  app.use('/auth', router)
  return app
}

function expectSetCookieSessionAttributes(setCookie: string | string[] | undefined): void {
  const list = setCookie == null ? [] : Array.isArray(setCookie) ? setCookie : [setCookie]
  expect(list.length).toBeGreaterThan(0)
  for (const c of list) {
    const lower = c.toLowerCase()
    expect(lower).toMatch(/httponly/)
    expect(lower).toMatch(/samesite=lax/)
    expect(lower).toMatch(/path=\//)
  }
}

/** `clearCookie` may omit `HttpOnly` on the expiry cookie; still assert path + name. */
function expectClearedQuiverSessionCookie(
  setCookie: string | string[] | undefined,
  opts?: { domain?: string },
): void {
  const list = setCookie == null ? [] : Array.isArray(setCookie) ? setCookie : [setCookie]
  expect(list.length).toBeGreaterThan(0)
  const c = list[0]!.toLowerCase()
  expect(c).toMatch(/quiver\.sid=/)
  expect(c).toMatch(/path=\//)
  if (opts?.domain != null) {
    expect(c).toContain(`domain=${opts.domain.toLowerCase()}`)
  }
}

function createRouter(ds: DataSource) {
  const pool = process.env.COGNITO_USER_POOL_ID!
  const clientId = process.env.COGNITO_APP_CLIENT_ID!
  return createAuthRouter({
    dataSource: ds,
    stateSigningSecret: '0'.repeat(32),
    refreshTokenEncryptionKey: Buffer.alloc(32, 1),
    idTokenVerifier: CognitoIdTokenVerifier.forTestJwks({
      issuer: buildCognitoIssuerIdToken(region, pool),
      audience: clientId,
      jwks,
    }),
    cognitoAppClient: { clientId: 'c', clientSecret: null },
    callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
    spaBaseUrl: 'https://app.example.com',
  })
}

describe('auth flow: callback, session, logout, Set-Cookie', () => {
  beforeAll(() => {
    process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.auth.us-east-2.amazoncognito.com'
    process.env.COGNITO_USER_POOL_ID = 'us-east-2_xxxx'
    process.env.COGNITO_APP_CLIENT_ID = 'testclientid'
    process.env.API_PUBLIC_BASE_URL = 'http://127.0.0.1:3000'
    process.env.SPA_BASE_URL = 'https://app.example.com'
    process.env.AUTH_REDIRECT_HOST_ALLOWLIST =
      'app.example.com,localhost,localhost:3000,localhost:3001,127.0.0.1'

    passport.serializeUser((r, done) => {
      done(null, (r as User).id)
    })
    passport.deserializeUser((id: number, done) => {
      const g = userHolder.u
      if (g && id === g.id) {
        return done(null, g)
      }
      return done(null, undefined)
    })
  })

  beforeEach(async () => {
    auditLog.length = 0
    revoked.length = 0
    const { privateKey, publicKey } = await generateKeyPair('RS256', { extractable: true })
    const privJwk = (await exportJWK(privateKey)) as JWK
    pubJwk = (await exportJWK(publicKey)) as JWK
    pubJwk.kid = 'k1'
    jwks = { keys: [pubJwk] }
    getSigningKey = async () =>
      (await importJWK({ ...privJwk, ...pubJwk, kid: pubJwk.kid! } as JWK)) as KeyLike
    const pool = process.env.COGNITO_USER_POOL_ID!
    const clientId = process.env.COGNITO_APP_CLIENT_ID!
    const issuer = buildCognitoIssuerIdToken(region, pool)
    const u = new User()
    u.id = 1
    u.slug = 'usr-test'
    u.email = 'u@acme.com'
    u.firstName = 'T'
    u.lastName = 'E'
    u.orgId = 1
    u.isAdmin = false
    u.cognitoSub = null
    u.deactivatedAt = null
    u.lastLoginAt = null
    userHolder.u = u
    const k = await getSigningKey()
    idToken = await new SignJWT({
      token_use: 'id',
      sub: 'cog-new-sub',
      email: 'u@acme.com',
      'cognito:username': 'cog-username-1',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(issuer)
      .setAudience(clientId)
      .setIssuedAt()
      .setExpirationTime('2h')
      .sign(k)
    await expect(
      verifyCognitoIdToken(
        CognitoIdTokenVerifier.forTestJwks({ issuer, audience: clientId, jwks }),
        idToken,
      ),
    ).resolves.toMatchObject({ cognitoSub: 'cog-new-sub' })
    vi.mocked(exchangeAuthorizationCode).mockResolvedValue({
      idToken,
      accessToken: 'at',
      refreshToken: 'rt-refresh-1',
    })
    vi.mocked(revokeRefreshToken).mockImplementation(async (token: string) => {
      revoked.push(token)
    })
  })

  it('GET /callback valid code → 302, session cookie, GET /auth/session 200; unsafe next in state is not used', async () => {
    const u = userHolder.u
    const dataSource = makeDataSource(u, auditLog)
    const app = withPassportAndSession(createRouter(dataSource))
    const state = createSignedOAuthState('https://evil.com/stolen', '0'.repeat(32))
    const agent = request.agent(app)
    const res1 = await agent.get('/auth/callback').query({ code: 'c1', state }).expect(302)
    const loc = res1.headers.location ?? ''
    expect(loc.includes('evil.com')).toBe(false)
    expect(loc).toMatch(/app\.example\.com/)
    expectSetCookieSessionAttributes(res1.headers['set-cookie'])
    const res2 = await agent.get('/auth/session').expect(200)
    expect(res2.body?.principal?.email).toBe('u@acme.com')
    expect(res2.body?.principal?.orgType).toBe(0)
    expect(res2.body?.principal?.canAccessPhi).toBe(true)
    expect(auditLog.some((a) => (a as { action: string }).action === 'COGNITO_SUB_LINKED')).toBe(
      true,
    )
    expect(vi.mocked(exchangeAuthorizationCode).mock.calls.length).toBeGreaterThan(0)
  })

  it('GET /callback with deactivated user → redirect auth_error=deactivated and audit LOGIN_REJECTED_DEACTIVATED', async () => {
    const u = userHolder.u
    u.deactivatedAt = new Date()
    const dataSource = makeDataSource(u, auditLog)
    const app = withPassportAndSession(createRouter(dataSource))
    const state = createSignedOAuthState('https://app.example.com/', '0'.repeat(32))
    const res = await request(app).get('/auth/callback').query({ code: 'c1', state }).expect(302)
    expect(res.headers.location).toMatch(/auth_error=deactivated/)
    expect(
      auditLog.some((a) => (a as { action: string }).action === 'LOGIN_REJECTED_DEACTIVATED'),
    ).toBe(true)
  })

  it('POST /auth/logout calls revokeRefreshToken and issues Set-Cookie for cleared session', async () => {
    const u = userHolder.u
    u.cognitoSub = 'cog-new-sub'
    u.deactivatedAt = null
    const dataSource = makeDataSource(u, auditLog)
    const app = withPassportAndSession(createRouter(dataSource))
    const state = createSignedOAuthState('https://app.example.com/home', '0'.repeat(32))
    const agent = request.agent(app)
    await agent.get('/auth/callback').query({ code: 'c1', state }).expect(302)
    const resOut = await agent.post('/auth/logout').expect(204)
    expect(revokeRefreshToken).toHaveBeenCalled()
    expect(revoked[0]).toBe('rt-refresh-1')
    expectClearedQuiverSessionCookie(resOut.headers['set-cookie'])
  })

  it('POST /auth/logout clears session cookie with Domain when SESSION_COOKIE_DOMAIN is set', async () => {
    const prevDomain = process.env.SESSION_COOKIE_DOMAIN
    process.env.SESSION_COOKIE_DOMAIN = '.example.com'
    try {
      const u = userHolder.u
      u.cognitoSub = 'cog-new-sub'
      u.deactivatedAt = null
      const dataSource = makeDataSource(u, auditLog)
      const app = withPassportAndSession(createRouter(dataSource))
      const state = createSignedOAuthState('https://app.example.com/home', '0'.repeat(32))
      const agent = request.agent(app)
      await agent.get('/auth/callback').query({ code: 'c1', state }).expect(302)
      const resOut = await agent.post('/auth/logout').expect(204)
      expectClearedQuiverSessionCookie(resOut.headers['set-cookie'], { domain: '.example.com' })
    } finally {
      if (prevDomain == null) {
        delete process.env.SESSION_COOKIE_DOMAIN
      } else {
        process.env.SESSION_COOKIE_DOMAIN = prevDomain
      }
    }
  })
})
