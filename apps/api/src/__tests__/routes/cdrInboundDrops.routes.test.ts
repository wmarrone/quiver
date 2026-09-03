/**
 * Route-level: `requireOperator` must wrap GET /api/cdr/inbound-drops.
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
      findOne: async () => null,
    }),
  } as unknown as DataSource
}

function platformSettings() {
  return {
    getFileFeedMissingTypeGraceHours: vi.fn().mockResolvedValue(6),
  } as never
}

function mountCdr() {
  const app = express()
  app.use(express.json())
  return app
}

describe('GET /api/cdr/inbound-drops requireOperator', () => {
  it('without principal returns 401', async () => {
    const app = mountCdr()
    app.use(
      '/api/cdr',
      createCdrRouter({
        dataSource: thinDataSource(),
        encryptedFields: {} as never,
        platformSettings: platformSettings(),
      }),
    )
    const res = await request(app).get('/api/cdr/inbound-drops').timeout(3000)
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
        platformSettings: platformSettings(),
      }),
    )
    const res = await request(app).get('/api/cdr/inbound-drops').timeout(3000)
    expect(res.status).toBe(403)
  })

  it('with operator returns inbound drops nested with practice files (not a flat list)', async () => {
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
        platformSettings: platformSettings(),
      }),
    )
    const res = await request(app).get('/api/cdr/inbound-drops').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual(
      expect.objectContaining({
        drops: [],
        missingTypeWarnings: expect.any(Array),
      }),
    )
    expect(Array.isArray(res.body.drops)).toBe(true)
    expect(res.body.files).toBeUndefined()
  })
})
