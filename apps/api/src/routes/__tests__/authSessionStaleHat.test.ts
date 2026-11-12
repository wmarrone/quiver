import express from 'express'
import request from 'supertest'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuthRouter } from '../auth'
import type { CognitoIdTokenVerifier } from '../../services/cognito/tokenVerifier'

vi.mock('../../services/operational/resolveOpsScope', () => ({
  resolveOpsScope: async () => ({ operationalScopeOrgCount: 1 }),
}))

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

type Listed = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isAdmin: number
  isProvider: number
  ehrSystem: null
  ehrPracticeId: null
}

const homeOrg = { id: 7, slug: 'home', type: 2, name: 'Home', deactivatedAt: null }
const userRow = {
  id: 7,
  slug: 'user1',
  email: 'ada@home.test',
  firstName: 'Ada',
  lastName: 'Home',
  orgId: 7,
  org: homeOrg,
  cognitoSub: 'sub-ada',
  deactivatedAt: null,
}

let listed: Listed[] = []

function dataSource(): DataSource {
  return {
    getRepository(entity: object) {
      if (entity === User) {
        return { findOne: async () => userRow }
      }
      if (entity === Org) {
        return { findOne: async () => ({ id: 7, isPracticeGroup: false }) }
      }
      if (entity === UserOrgMembership) {
        return {
          findOne: async (opts: { where: { orgId?: number } }) => {
            if (opts.where.orgId === 7) {
              return { isAdmin: false, isProvider: true, nonclinicalScope: 1, deactivatedAt: null }
            }
            return null
          },
          createQueryBuilder() {
            const qb = {
              innerJoin: () => qb,
              select: () => qb,
              addSelect: () => qb,
              where: () => qb,
              andWhere: () => qb,
              orderBy: () => qb,
              getRawOne: async () => null,
              getRawMany: async () => listed,
            }
            return qb
          },
        }
      }
      return { findOne: async () => null }
    },
  } as unknown as DataSource
}

function app(session: { activeOrgId?: number }) {
  const server = express()
  server.use((req, _res, next) => {
    Object.assign(req, {
      user: { id: 7 },
      isAuthenticated: () => true,
      session,
    })
    next()
  })
  server.use(
    '/auth',
    createAuthRouter({
      dataSource: dataSource(),
      stateSigningSecret: '0'.repeat(32),
      refreshTokenEncryptionKey: Buffer.alloc(32, 1),
      idTokenVerifier: {} as CognitoIdTokenVerifier,
      cognitoAppClient: { clientId: 'c', clientSecret: null },
      callbackRedirectUri: 'http://127.0.0.1:3000/auth/callback',
      spaBaseUrl: 'https://app.example.com',
    }),
  )
  return server
}

describe('GET /auth/session stale hat', () => {
  beforeAll(() => {
    process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.auth.us-east-2.amazoncognito.com'
    process.env.COGNITO_USER_POOL_ID = 'us-east-2_xxxx'
    process.env.COGNITO_APP_CLIENT_ID = 'testclientid'
    process.env.API_PUBLIC_BASE_URL = 'http://127.0.0.1:3000'
  })

  it('refuses a revoked hat, clears it, and then asks for a selection when another membership remains', async () => {
    listed = [
      {
        orgId: 7,
        orgSlug: 'home',
        orgName: 'Home',
        orgType: 2,
        isAdmin: 0,
        isProvider: 1,
        ehrSystem: null,
        ehrPracticeId: null,
      },
      {
        orgId: 8,
        orgSlug: 'spare',
        orgName: 'Spare',
        orgType: 2,
        isAdmin: 1,
        isProvider: 0,
        ehrSystem: null,
        ehrPracticeId: null,
      },
    ]
    const session: { activeOrgId?: number } = { activeOrgId: 999 }
    const res = await request(app(session)).get('/auth/session')
    expect(res.status).toBe(403)
    expect(res.body).toMatchObject({
      type: '/problems/active-org-unavailable',
      status: 403,
    })
    expect(session.activeOrgId).toBeUndefined()
    const again = await request(app(session)).get('/auth/session')
    expect(again.status).toBe(200)
    expect(again.body.principal).toMatchObject({
      orgId: 7,
      orgSlug: 'home',
      isAdmin: false,
      isProvider: true,
      needsOrgSelection: true,
    })
  })

  it('falls back to the default org without a selection when it is the only membership left', async () => {
    listed = [
      {
        orgId: 7,
        orgSlug: 'home',
        orgName: 'Home',
        orgType: 2,
        isAdmin: 0,
        isProvider: 1,
        ehrSystem: null,
        ehrPracticeId: null,
      },
    ]
    const session: { activeOrgId?: number } = { activeOrgId: 999 }
    const refused = await request(app(session)).get('/auth/session')
    expect(refused.status).toBe(403)
    const res = await request(app(session)).get('/auth/session')
    expect(res.status).toBe(200)
    expect(res.body.principal).toMatchObject({
      orgId: 7,
      orgSlug: 'home',
      needsOrgSelection: false,
    })
  })
})
