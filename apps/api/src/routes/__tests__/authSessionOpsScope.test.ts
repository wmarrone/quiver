import express from 'express'
import request from 'supertest'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { createAuthRouter } from '../auth'
import { resolveMergedOrgAdmission } from '../../services/authz/mergedOrgAdmission'
import { resolveOpsScope } from '../../services/operational/resolveOpsScope'
import type { CognitoIdTokenVerifier } from '../../services/cognito/tokenVerifier'

vi.mock('../../services/operational/resolveOpsScope', () => ({
  resolveOpsScope: vi.fn(),
}))

vi.mock('../../services/authz/mergedOrgAdmission', () => ({
  resolveMergedOrgAdmission: vi.fn(),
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

const network = ORG_TYPE_BY_KEY.get('network')!.code
const practice = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const homeOrg = { id: 7, slug: 'home', type: network, name: 'Home', deactivatedAt: null }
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

function org(id: number, type: number) {
  return { id, slug: `o${id}`, name: `Org ${id}`, type, ehrSystem: null, ehrPracticeId: null }
}

function dataSource(): DataSource {
  return {
    getRepository(entity: object) {
      if (entity === User) {
        return { findOne: async () => userRow }
      }
      if (entity === Org) {
        return { findOne: async () => ({ id: 7, type: network, isPracticeGroup: false }) }
      }
      if (entity === UserOrgMembership) {
        return {
          findOne: async () => ({
            isAdmin: true,
            isProvider: false,
            nonclinicalScope: 1,
            deactivatedAt: null,
          }),
          createQueryBuilder() {
            const qb = {
              innerJoin: () => qb,
              select: () => qb,
              addSelect: () => qb,
              where: () => qb,
              andWhere: () => qb,
              orderBy: () => qb,
              getRawOne: async () => null,
              getRawMany: async () => [
                {
                  orgId: 7,
                  orgSlug: 'home',
                  orgName: 'Home',
                  orgType: network,
                  isAdmin: 1,
                  isProvider: 0,
                  ehrSystem: null,
                  ehrPracticeId: null,
                },
              ],
            }
            return qb
          },
        }
      }
      return { findOne: async () => null }
    },
  } as unknown as DataSource
}

function app() {
  const server = express()
  server.use((req, _res, next) => {
    Object.assign(req, {
      user: { id: 7 },
      isAuthenticated: () => true,
      session: {},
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

describe('GET /auth/session readable practice count', () => {
  beforeAll(() => {
    process.env.COGNITO_OAUTH_BASE_URL = 'https://pool.auth.us-east-2.amazoncognito.com'
    process.env.COGNITO_USER_POOL_ID = 'us-east-2_xxxx'
    process.env.COGNITO_APP_CLIENT_ID = 'testclientid'
    process.env.API_PUBLIC_BASE_URL = 'http://127.0.0.1:3000'
  })

  beforeEach(() => {
    vi.mocked(resolveOpsScope).mockResolvedValue({
      self: org(7, network),
      practices: [org(11, practice), org(12, practice)],
      coverageNetworks: [],
      scopeOrgIds: [7, 11, 12],
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 2,
    } as never)
    vi.mocked(resolveMergedOrgAdmission).mockImplementation(async (_db, input) => {
      if (input.targetOrgId === 12) {
        return { admission: { stakeholderReadOnly: true }, tree: null } as never
      }
      return {
        admission: { stakeholderReadOnly: false },
        tree: { nodesByOrgId: new Map() },
      } as never
    })
  })

  it('excludes a stakeholder-only practice from the session count', async () => {
    const res = await request(app()).get('/auth/session')
    expect(res.status).toBe(200)
    expect(res.body.principal.operationalScopeOrgCount).toBe(1)
    expect(resolveOpsScope).toHaveBeenCalled()
  })
})
