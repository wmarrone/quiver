import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import {
  createAuthDomainsApiRouter,
  type MountAuthDomainRoutesDeps,
} from '../../routes/authDomains'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

function makeApp(principal: Principal) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: Principal }).principal = principal
    next()
  })
  app.use('/api/auth-domains', createAuthDomainsApiRouter({} as MountAuthDomainRoutesDeps))
  return app
}

describe('GET /api/auth-domains/:slug/users guard', () => {
  it('returns 403 for a non-operator', async () => {
    const p = testPrincipal({
      userId: 2,
      orgId: 20,
      orgSlug: 'acme',
      orgType: 2,
      isAdmin: true,
      homeIsAdmin: true,
      homeOrgType: 2,
    })
    const res = await request(makeApp(p)).get('/api/auth-domains/adslug/users')
    expect(res.status).toBe(403)
    expect(res.body.type).toContain('forbidden')
  })
})
