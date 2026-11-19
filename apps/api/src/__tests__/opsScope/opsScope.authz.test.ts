import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createOpsScopeRouter } from '../../routes/opsScope'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()
const mockResolveOpsScope = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

vi.mock('../../services/operational/resolveOpsScope', () => ({
  resolveOpsScope: (...args: unknown[]) => mockResolveOpsScope(...args),
}))

vi.mock('../../services/operational/readableOpsScope', () => ({
  readableOpsScope: (...args: unknown[]) => mockResolveOpsScope(...args),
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
  app.use('/api/ops-scope', createOpsScopeRouter({} as DataSource))
  return app
}

describe('GET /api/ops-scope/practices authz', () => {
  beforeEach(() => {
    mockResolve.mockReset()
    mockResolveOpsScope.mockReset()
    mockResolveOpsScope.mockResolvedValue({
      self: {
        id: 1,
        slug: 'home',
        name: 'Home',
        type: 2,
        ehrSystem: 1,
        ehrPracticeId: '1333',
      },
      practices: [],
      coverageNetworks: [],
      scopeOrgIds: [1],
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    })
  })

  it('allows vcp.calculator without IWMS grants', async () => {
    const res = await request(appWithFeatures(['vcp.calculator'])).get('/api/ops-scope/practices')
    expect(res.status).toBe(200)
    expect(res.body.operationalScopeOrgCount).toBe(1)
    expect(res.body.practices).toEqual([
      {
        orgId: 1,
        orgSlug: 'home',
        name: 'Home',
        ehrSystem: 1,
        ehrPracticeId: '1333',
        isSelf: true,
      },
    ])
  })

  it('denies when neither IWMS nor VCP is granted', async () => {
    const res = await request(appWithFeatures([])).get('/api/ops-scope/practices')
    expect(res.status).toBe(403)
  })
})
