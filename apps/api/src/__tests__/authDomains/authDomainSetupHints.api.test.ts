import express from 'express'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createInternalAuthDomainsRouter } from '../../routes/authDomains.js'
import type { MountAuthDomainRoutesDeps } from '../../routes/authDomains.js'
import { testPrincipal } from '../testPrincipal.js'

const COGNITO_BASE = 'https://quiver-test.auth.us-east-2.amazoncognito.com'

function makeApp() {
  const deps = {
    dataSource: {} as MountAuthDomainRoutesDeps['dataSource'],
    secrets: {} as MountAuthDomainRoutesDeps['secrets'],
    secretsManagerClient: {} as MountAuthDomainRoutesDeps['secretsManagerClient'],
    encryptedFields: {} as MountAuthDomainRoutesDeps['encryptedFields'],
    cognito: {} as MountAuthDomainRoutesDeps['cognito'],
    platformSettings: {
      getEffective: async () => ({}),
      replaceAll: async () => ({ changes: {} }),
      clearAll: async () => ({ changes: {} }),
      clearCache: () => {},
      getSunoClientOptions: async () => ({}),
    } as unknown as MountAuthDomainRoutesDeps['platformSettings'],
  }
  const platformOperator = testPrincipal({
    userId: 1,
    orgId: 1,
    orgType: PLATFORM_ORG_TYPE_CODE,
    effectiveOrgType: PLATFORM_ORG_TYPE_CODE,
    homeOrgType: PLATFORM_ORG_TYPE_CODE,
    homeIsAdmin: true,
    isAdmin: true,
  })
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = platformOperator
    next()
  })
  app.use('/api/internal', createInternalAuthDomainsRouter(deps))
  return app
}

describe('GET /api/internal/auth-domains/setup-hints', () => {
  beforeEach(() => {
    process.env.COGNITO_OAUTH_BASE_URL = COGNITO_BASE
  })

  afterEach(() => {
    delete process.env.COGNITO_OAUTH_BASE_URL
  })

  it('returns Cognito IdP redirect URI for operator UI', async () => {
    const app = makeApp()
    const res = await request(app).get('/api/internal/auth-domains/setup-hints')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      cognitoIdpRedirectUri: `${COGNITO_BASE}/oauth2/idpresponse`,
    })
  })
})
