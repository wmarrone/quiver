import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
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

describe('planner mutation provenance', () => {
  const mutations = [
    ['post', '/api/vcp/plans/plan_demo/status'],
    ['delete', '/api/vcp/plans/plan_demo'],
    ['post', '/api/vcp/plans/plan_demo/groups'],
    ['patch', '/api/vcp/plans/plan_demo/groups/group_demo'],
    ['delete', '/api/vcp/plans/plan_demo/groups/group_demo'],
    ['post', '/api/vcp/plans/plan_demo/units'],
    ['patch', '/api/vcp/plans/plan_demo/units/unit_demo'],
    ['delete', '/api/vcp/plans/plan_demo/units/unit_demo'],
    ['post', '/api/vcp/plans/plan_demo/revisions'],
    ['delete', '/api/vcp/plans/plan_demo/revisions/draft'],
    ['post', '/api/vcp/plans/plan_demo/revisions/publish'],
  ] as const

  function appFor(homeOrgType: number, stakeholderEntry = false) {
    mockResolve.mockResolvedValue({
      features: ['vcp.planner', 'vcp.calculator'],
      decisions: {
        'vcp.planner': { granted: true, visible: true },
        'vcp.calculator': { granted: true, visible: true },
      },
    })
    const caller = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: homeOrgType,
      homeOrgType,
      stakeholderEntry,
    })
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = caller
      next()
    })
    app.use('/api/vcp', createVcpRouter({} as DataSource))
    return app
  }

  it('denies an investor on status, delete, groups, units, and revisions before the service', async () => {
    const investor = ORG_TYPE_BY_KEY.get('investor')!.code
    const app = appFor(investor)
    for (const [method, path] of mutations) {
      const res = await request(app)[method](path).send({})
      expect(res.status, path).toBe(403)
      expect(res.body.type, path).toContain('cross-org-denied')
    }
  })

  it('denies a stakeholder switch and lets a network admin reach validation', async () => {
    const network = ORG_TYPE_BY_KEY.get('network')!.code
    const switched = appFor(network, true)
    const denied = await request(switched).post('/api/vcp/plans/plan_demo/status').send({})
    expect(denied.status).toBe(403)
    expect(denied.body.type).toContain('cross-org-denied')

    const allowed = appFor(network, false)
    const res = await request(allowed).post('/api/vcp/plans/plan_demo/status').send({})
    expect(res.status).toBe(400)
    expect(res.body.type).not.toContain('cross-org-denied')
  })
})
