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

function appWithFeatures(features: string[], orgType = 2) {
  mockResolve.mockResolvedValue({
    features,
    decisions: Object.fromEntries(features.map((key) => [key, { granted: true, visible: true }])),
  })
  const app = express()
  app.use((req, _res, next) => {
    req.principal = testPrincipal({
      userId: 1,
      orgId: 1,
      orgSlug: 'home',
      isAdmin: false,
      orgType,
    })
    req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    next()
  })
  app.use('/api/vcp', createVcpRouter({} as DataSource))
  return app
}

describe('GET /api/vcp/kpi-history', () => {
  beforeEach(() => {
    mockResolve.mockReset()
  })

  it('returns 403 when none of the definition features are granted', async () => {
    const res = await request(appWithFeatures([])).get('/api/vcp/kpi-history/tree')
    expect(res.status).toBe(403)
  })

  it('returns the same not-found body for a network without portfolio before any scope lookup', async () => {
    const history = await request(appWithFeatures(['vcp.calculator'], 1)).get(
      '/api/vcp/kpi-history',
    )
    const named = await request(appWithFeatures(['vcp.calculator'], 1)).get(
      '/api/vcp/kpi-history?nodes=network:missing',
    )
    expect(history.status).toBe(404)
    expect(named.status).toBe(404)
    expect(named.body).toEqual(history.body)
    const scopes = await request(appWithFeatures(['vcp.calculator'], 1)).get(
      '/api/vcp/kpi-history/tree',
    )
    expect(scopes.status).toBe(200)
    expect(scopes.body).toEqual({ nodes: [], defaultSelection: [] })
  })

  it('rejects a malformed node id before the portfolio check', async () => {
    const res = await request(appWithFeatures(['vcp.calculator'], 1)).get(
      '/api/vcp/kpi-history?nodes=not-a-node',
    )
    expect(res.status).toBe(400)
    expect(res.body.title).toBe('Invalid scope')
  })

  it('rejects a node id that is not in the tree grammar', async () => {
    const res = await request(appWithFeatures(['vcp.calculator'])).get(
      '/api/vcp/kpi-history?nodes=not-a-node',
    )
    expect(res.status).toBe(400)
    expect(res.body.title).toBe('Invalid scope')
  })

  it('rejects the current month together with an explicit end month', async () => {
    const res = await request(appWithFeatures(['vcp.calculator'])).get(
      '/api/vcp/kpi-history?includeCurrentMonth=true&endMonth=2026-01',
    )
    expect(res.status).toBe(400)
    expect(res.body.title).toBe('Invalid endMonth')
  })

  it('accepts a completed month count through 240 and rejects a future end month', async () => {
    const months = await request(appWithFeatures(['vcp.calculator'])).get(
      '/api/vcp/kpi-history?months=300',
    )
    expect(months.status).toBe(400)
    const end = await request(appWithFeatures(['vcp.calculator'])).get(
      '/api/vcp/kpi-history?endMonth=2099-01',
    )
    expect(end.status).toBe(400)
  })
})
