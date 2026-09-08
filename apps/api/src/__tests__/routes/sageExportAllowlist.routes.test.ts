import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { createCdrRouter } from '../../routes/cdr'
import { testPrincipal } from '../testPrincipal'

function thinDataSource(): DataSource {
  return {
    getRepository: () => ({
      find: async () => [],
      findOne: async () => null,
      save: async () => ({}),
      create: (v: unknown) => v,
    }),
    transaction: async (fn: (m: unknown) => Promise<unknown>) =>
      fn({
        getRepository: () => ({
          find: async () => [],
          save: async () => ({}),
          create: (v: unknown) => v,
        }),
      }),
  } as unknown as DataSource
}

function platformSettings() {
  return {
    getFileFeedMissingTypeGraceHours: vi.fn().mockResolvedValue(6),
  } as never
}

function mount(principal: 'none' | 'user' | 'operator') {
  const auditLog = vi.fn().mockResolvedValue(undefined)
  const app = express()
  app.use(express.json())
  if (principal !== 'none') {
    app.use((req, _res, next) => {
      req.principal =
        principal === 'operator'
          ? testPrincipal({
              userId: 1,
              orgId: 1,
              isAdmin: true,
              orgType: PLATFORM_ORG_TYPE_CODE,
              homeIsAdmin: true,
              homeOrgType: PLATFORM_ORG_TYPE_CODE,
              effectiveOrgId: 1,
            })
          : testPrincipal({
              userId: 2,
              orgId: 2,
              isAdmin: false,
              orgType: 2,
              homeIsAdmin: false,
              homeOrgType: 2,
            })
      req.audit = { log: auditLog } as never
      next()
    })
  }
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: thinDataSource(),
      encryptedFields: {} as never,
      platformSettings: platformSettings(),
      inboundInboxStore: null,
    }),
  )
  return { app, auditLog }
}

describe('GET/PUT /api/cdr/sage-export-allowlist requireOperator', () => {
  it('GET without principal returns 401', async () => {
    const res = await request(mount('none').app).get('/api/cdr/sage-export-allowlist').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('GET with non-operator returns 403', async () => {
    const res = await request(mount('user').app).get('/api/cdr/sage-export-allowlist').timeout(3000)
    expect(res.status).toBe(403)
  })

  it('PUT with non-operator returns 403', async () => {
    const res = await request(mount('user').app)
      .put('/api/cdr/sage-export-allowlist')
      .send({ orgSlugs: [] })
      .timeout(3000)
    expect(res.status).toBe(403)
  })

  it('operator GET returns an empty allowlist', async () => {
    const res = await request(mount('operator').app).get('/api/cdr/sage-export-allowlist').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ entries: [] })
  })

  it('operator PUT empty array is valid and publishes nothing', async () => {
    const res = await request(mount('operator').app)
      .put('/api/cdr/sage-export-allowlist')
      .send({ orgSlugs: [] })
      .timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ entries: [] })
  })

  it('GET publishes without principal returns 401', async () => {
    const res = await request(mount('none').app).get('/api/cdr/sage-export-publishes').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('GET publishes with non-operator returns 403', async () => {
    const res = await request(mount('user').app).get('/api/cdr/sage-export-publishes').timeout(3000)
    expect(res.status).toBe(403)
  })

  it('operator GET publishes returns ids/keys only and writes an audit row', async () => {
    const { app, auditLog } = mount('operator')
    const res = await request(app).get('/api/cdr/sage-export-publishes').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ publishes: [] })
    expect(JSON.stringify(res.body)).not.toMatch(/patient_id/)
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.sageExportPublish.list,
        resourceType: 'sage_export_publish',
        details: expect.objectContaining({ count: 0, slugs: [] }),
      }),
      expect.anything(),
    )
  })
})
