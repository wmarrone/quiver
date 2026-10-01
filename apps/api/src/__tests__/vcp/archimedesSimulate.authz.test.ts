import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createArchimedesRouter } from '../../routes/archimedes'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const principal = testPrincipal({
  userId: 1,
  orgId: 1,
  orgSlug: 'home',
  isAdmin: false,
  orgType: 2,
})

function appWithFeatures(features: string[]) {
  mockResolve.mockResolvedValue({
    features,
    decisions: Object.fromEntries(features.map((k) => [k, { granted: true, visible: true }])),
  })
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: typeof principal }).principal = principal
    next()
  })
  app.use('/api/archimedes', createArchimedesRouter({} as DataSource))
  return app
}

describe('Archimedes simulate authz', () => {
  beforeEach(() => {
    mockResolve.mockReset()
  })

  it.each(['vcp.calculator', 'vcp.planner'])(
    'POST /simulate with only %s passes the guard',
    async (feature) => {
      const res = await request(appWithFeatures([feature]))
        .post('/api/archimedes/simulate')
        .send({})
      expect(res.status).toBe(400)
    },
  )

  it('POST /simulate is 403 with neither grant', async () => {
    const res = await request(appWithFeatures([])).post('/api/archimedes/simulate').send({})
    expect(res.status).toBe(403)
  })

  it('POST /planner/simulate stays 403 with only vcp.calculator', async () => {
    const res = await request(appWithFeatures(['vcp.calculator']))
      .post('/api/archimedes/planner/simulate')
      .send({})
    expect(res.status).toBe(403)
  })
})
