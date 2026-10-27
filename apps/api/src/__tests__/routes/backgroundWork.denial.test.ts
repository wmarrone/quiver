import express from 'express'
import request from 'supertest'
import { describe, expect, it } from 'vitest'
import type { DataSource } from 'typeorm'
import { createOperatorBackgroundWorkRouter } from '../../routes/operatorBackgroundWork'
import { testPrincipal } from '../testPrincipal'

function app() {
  const server = express()
  server.use(express.json())
  server.use((req, _res, next) => {
    req.principal = testPrincipal({
      userId: 2,
      orgId: 4,
      orgSlug: 'river',
      isAdmin: true,
      homeIsAdmin: true,
      orgType: 2,
      homeOrgType: 2,
      roleKeys: ['practice_manager'],
    })
    next()
  })
  server.use('/api/operator/background-work', createOperatorBackgroundWorkRouter({} as DataSource))
  return server
}

describe('operator background work routes', () => {
  it('returns 403 for a practice session', async () => {
    const server = app()
    const list = await request(server).get('/api/operator/background-work')
    const locations = await request(server).get(
      '/api/operator/background-work/locations?orgSlug=river',
    )
    const snapshot = await request(server).post('/api/operator/background-work/vcp-precompute')
    const dryRun = await request(server)
      .post('/api/operator/background-work/vcp-precompute')
      .send({ orgSlug: 'river', dryRun: true })
    const apply = await request(server)
      .post('/api/operator/background-work/vcp-precompute')
      .send({ orgSlug: 'river', receiptSlug: 'a'.repeat(24) })
    const visitDates = await request(server).post(
      '/api/operator/background-work/vcp-recompute-visit-dates',
    )
    expect(list.status).toBe(403)
    expect(locations.status).toBe(403)
    expect(snapshot.status).toBe(403)
    expect(dryRun.status).toBe(403)
    expect(apply.status).toBe(403)
    expect(visitDates.status).toBe(403)
  })
})
