import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE, roleKeysForUser } from '@quiver/types'
import { createUsersRouter } from '../../routes/users'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type { DataSource } from 'typeorm'

function makeApp(principal: Principal) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: Principal }).principal = principal
    next()
  })
  app.use('/api/users', createUsersRouter({} as DataSource))
  return app
}

describe('PUT /api/users/:slug/home-org guard', () => {
  it('returns 403 for a customer org admin', async () => {
    const p = testPrincipal({
      userId: 2,
      orgId: 20,
      orgSlug: 'acme',
      orgType: 2,
      isAdmin: true,
      homeIsAdmin: true,
      homeOrgType: 2,
      roleKeys: roleKeysForUser(2, false, true, false),
    })
    const res = await request(makeApp(p))
      .put('/api/users/someone/home-org')
      .send({ orgSlug: 'acme' })
    expect(res.status).toBe(403)
    expect(res.body.type).toContain('forbidden')
  })

  it('returns 403 when an operator is impersonating', async () => {
    const p = testPrincipal({
      userId: 9,
      orgId: 1,
      orgSlug: 'platform',
      orgType: PLATFORM_ORG_TYPE_CODE,
      isAdmin: true,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      actingAsUserId: 99,
    })
    const res = await request(makeApp(p))
      .put('/api/users/someone/home-org')
      .send({ orgSlug: 'acme' })
    expect(res.status).toBe(403)
  })

  it('returns 403 for a non-admin platform member', async () => {
    const p = testPrincipal({
      userId: 3,
      orgId: 1,
      orgSlug: 'platform',
      orgType: PLATFORM_ORG_TYPE_CODE,
      isAdmin: false,
      homeIsAdmin: false,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
    })
    const res = await request(makeApp(p))
      .put('/api/users/someone/home-org')
      .send({ orgSlug: 'acme' })
    expect(res.status).toBe(403)
  })
})
