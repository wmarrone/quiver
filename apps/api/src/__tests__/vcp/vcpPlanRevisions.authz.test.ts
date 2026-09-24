import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createVcpRouter } from '../../routes/vcp'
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
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: typeof principal }).principal = principal
    next()
  })
  app.use('/api/vcp', createVcpRouter({} as DataSource))
  return app
}

describe('POST /api/vcp/plans/:slug/revisions authz', () => {
  beforeEach(() => {
    mockResolve.mockReset()
  })

  it('is 403 without vcp.calculator or vcp.planner', async () => {
    const res = await request(appWithFeatures([])).post('/api/vcp/plans/plan_demo/revisions')
    expect(res.status).toBe(403)
  })
})
