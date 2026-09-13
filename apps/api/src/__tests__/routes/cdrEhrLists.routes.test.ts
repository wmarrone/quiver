/**
 * Route-level: `requireOperator` must wrap GET /api/cdr/ehr-lists.
 * A controller-only test would still pass if the route were mounted unguarded.
 */
import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { createCdrRouter } from '../../routes/cdr'
import { testPrincipal } from '../testPrincipal'

function thinDataSource(): DataSource {
  return {
    getRepository: () => ({
      find: async () => [],
    }),
  } as unknown as DataSource
}

function mountCdr() {
  const app = express()
  app.use(express.json())
  return app
}

describe('GET /api/cdr/ehr-lists requireOperator', () => {
  it('without principal returns 401', async () => {
    const app = mountCdr()
    app.use(
      '/api/cdr',
      createCdrRouter({
        dataSource: thinDataSource(),
        encryptedFields: {} as never,
        platformSettings: {} as never,
      }),
    )
    const res = await request(app).get('/api/cdr/ehr-lists').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('with non-operator principal returns 403', async () => {
    const app = mountCdr()
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 2,
        orgId: 2,
        isAdmin: false,
        orgType: 2,
        homeIsAdmin: false,
        homeOrgType: 2,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use(
      '/api/cdr',
      createCdrRouter({
        dataSource: thinDataSource(),
        encryptedFields: {} as never,
        platformSettings: {} as never,
      }),
    )
    const res = await request(app).get('/api/cdr/ehr-lists').timeout(3000)
    expect(res.status).toBe(403)
  })

  it('with operator reaches the handler (200 empty catalogs)', async () => {
    const app = mountCdr()
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        isAdmin: true,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeIsAdmin: true,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
        effectiveOrgId: 1,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
      next()
    })
    app.use(
      '/api/cdr',
      createCdrRouter({
        dataSource: thinDataSource(),
        encryptedFields: {} as never,
        platformSettings: {} as never,
      }),
    )
    const res = await request(app).get('/api/cdr/ehr-lists').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      tags: [],
      managedCarePlans: [],
      referralSources: [],
    })
  })
})
