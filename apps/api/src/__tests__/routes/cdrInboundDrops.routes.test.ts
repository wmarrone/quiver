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
      count: async () => 0,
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
        truncated: false,
        listedCount: 0,
      }),
    )
    expect(Array.isArray(res.body.drops)).toBe(true)
    expect(res.body.files).toBeUndefined()
  })

  it('returns 500 when mapped drop output fails the response schema', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const badDrop = {
      slug: 'dropslugxxxxxxxxxxxx',
      sourceKey: 'partners/suno/inbound/patient_report_09_02_2026_02_00_00.csv',
      sourceVersionId: 'v1',
      kind: 'not-a-kind',
      deliveryId: '2026_09_02_02_00_00',
      objectBytes: '120',
      rowCount: 0,
      rowsUnassigned: 0,
      rowsMalformed: 0,
      practiceCount: 0,
      status: 'ok',
      failureReason: null,
      headerLine: 'practice_id,patient_id',
      headerNewline: '\n',
      receivedAt: new Date('2026-09-02T02:10:00Z'),
      splitFinishedAt: new Date('2026-09-02T02:11:00Z'),
      files: [],
    }
    const ds = {
      getRepository: () => ({
        find: async () => [badDrop],
        findOne: async () => null,
        count: async () => 1,
      }),
    } as unknown as DataSource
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
        dataSource: ds,
        encryptedFields: {} as never,
        platformSettings: platformSettings(),
        inboundInboxStore: null,
      }),
    )
    const res = await request(app).get('/api/cdr/inbound-drops').timeout(3000)
    expect(res.status).toBe(500)
    expect(res.body.title).toBe('Inbound drop list failed validation')
    expect(JSON.stringify(res.body)).not.toMatch(/headerLine/)
    expect(JSON.stringify(res.body)).not.toMatch(/practice_id,/)
    expect(errorSpy).toHaveBeenCalledWith(
      '[cdr-inbound-drops] schema drift',
      expect.objectContaining({
        issueCount: expect.any(Number),
        paths: expect.any(Array),
        codes: expect.any(Array),
      }),
    )
    errorSpy.mockRestore()
  })
})

function operatorApp(inboxStore?: Parameters<typeof createCdrRouter>[0]['inboundInboxStore']) {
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
      inboundInboxStore: inboxStore,
    }),
  )
  app.use(
    (err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (res.headersSent) {
        next(err)
        return
      }
      res.status(500).json({ title: 'Broken', status: 500 })
    },
  )
  return app
}

describe('GET /api/cdr/inbound-inbox requireOperator', () => {
  it('without principal returns 401', async () => {
    const app = mountCdr()
    app.use(
      '/api/cdr',
      createCdrRouter({
        dataSource: thinDataSource(),
        encryptedFields: {} as never,
        platformSettings: platformSettings(),
        inboundInboxStore: null,
      }),
    )
    const res = await request(app).get('/api/cdr/inbound-inbox').timeout(3000)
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
        inboundInboxStore: null,
      }),
    )
    const res = await request(app).get('/api/cdr/inbound-inbox').timeout(3000)
    expect(res.status).toBe(403)
  })

  it('with operator and no file relay returns configured=false and no objects', async () => {
    const res = await request(operatorApp(null)).get('/api/cdr/inbound-inbox').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      configured: false,
      objects: [],
      truncated: false,
      listedCount: 0,
    })
    expect(JSON.stringify(res.body)).not.toMatch(/practice_id,/)
  })

  it('drops keys outside the inbound prefix and never returns CSV cells', async () => {
    const store = {
      listInboundInbox: async () => [
        {
          key: 'partners/suno/inbound/sale_report_09_02_2026_02_00_00.csv',
          lastModified: new Date('2026-09-02T02:05:00Z'),
          size: 40,
          versionId: 'v1',
        },
        {
          key: 'cdr/suno/split/1333/sale/2026_09_02_02_00_00_v1.csv',
          lastModified: new Date('2026-09-02T02:06:00Z'),
          size: 12,
          versionId: 'v1',
        },
        {
          key: 'partners/sage/outbound/sale_report_09_02_2026_02_00_00.csv',
          lastModified: new Date('2026-09-02T02:07:00Z'),
          size: 12,
          versionId: 'v1',
        },
        {
          key: 'partners/sage/outbound/input/sale_report_09_02_2026_02_00_00.csv',
          lastModified: new Date('2026-09-02T02:08:00Z'),
          size: 12,
          versionId: 'v1',
        },
        {
          key: 'partners/sage/outbound/output/sale_report_09_02_2026_02_00_00.csv',
          lastModified: new Date('2026-09-02T02:09:00Z'),
          size: 12,
          versionId: 'v1',
        },
        {
          key: 'partners/sage/outbound/error/sale_report_09_02_2026_02_00_00.csv',
          lastModified: new Date('2026-09-02T02:10:00Z'),
          size: 12,
          versionId: 'v1',
        },
      ],
    } as never
    const res = await request(operatorApp(store)).get('/api/cdr/inbound-inbox').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body.configured).toBe(true)
    expect(res.body.objects).toEqual([
      {
        key: 'partners/suno/inbound/sale_report_09_02_2026_02_00_00.csv',
        size: 40,
        lastModified: '2026-09-02T02:05:00.000Z',
        versionId: 'v1',
      },
    ])
    expect(JSON.stringify(res.body)).not.toMatch(/patient_id/)
    expect(res.body.objects[0]).not.toHaveProperty('body')
    expect(res.body.objects[0]).not.toHaveProperty('csv')
  })

  it('GET /inbound-drops still 200 when inbox List fails', async () => {
    const store = {
      listInboundInbox: async () => {
        throw new Error('ListBucket denied')
      },
    } as never
    const app = operatorApp(store)
    const drops = await request(app).get('/api/cdr/inbound-drops').timeout(3000)
    expect(drops.status).toBe(200)
    const inbox = await request(app).get('/api/cdr/inbound-inbox').timeout(3000)
    expect(inbox.status).toBe(500)
  })
})
