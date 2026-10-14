import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { createBullseyeRouter } from '../../routes/bullseye'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

function appWith(principal?: ReturnType<typeof testPrincipal>) {
  const app = express()
  app.use((req, _res, next) => {
    if (principal != null) {
      req.principal = principal
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    }
    next()
  })
  app.use(
    '/api/bullseye',
    createBullseyeRouter({} as DataSource, {
      getBullseyeDefaultChart: async () => ({ rings: 2, breakpoints: [4, 9] }),
    }),
  )
  return app
}

describe('GET /api/bullseye/defaults', () => {
  beforeEach(() => {
    mockResolve.mockReset()
  })

  it('returns 401 without a session', async () => {
    const res = await request(appWith()).get('/api/bullseye/defaults').timeout(3000)
    expect(res.status).toBe(401)
  })

  it('returns 403 and audits AUTHZ_FORBIDDEN when neither bullseye feature is granted', async () => {
    const audit = vi.fn().mockResolvedValue(undefined)
    mockResolve.mockResolvedValue({ features: [], decisions: {} })
    const app = express()
    app.use((req, _res, next) => {
      req.principal = testPrincipal({ userId: 1, orgId: 1, canAccessPhi: true })
      req.audit = { log: audit } as never
      next()
    })
    app.use(
      '/api/bullseye',
      createBullseyeRouter({} as DataSource, {
        getBullseyeDefaultChart: async () => ({ rings: 2, breakpoints: [4, 9] }),
      }),
    )
    const res = await request(app).get('/api/bullseye/defaults').timeout(3000)
    expect(res.status).toBe(403)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTHZ_FORBIDDEN' }),
      expect.anything(),
    )
  })

  it('returns 403 and audits AUTHZ_FORBIDDEN when canAccessPhi is false', async () => {
    const audit = vi.fn().mockResolvedValue(undefined)
    mockResolve.mockResolvedValue({
      features: [],
      decisions: {
        'bullseye.simulator': { granted: false, reason: 'phi-restricted' },
        'bullseye.viewer': { granted: false, reason: 'phi-restricted' },
      },
    })
    const app = express()
    app.use((req, _res, next) => {
      req.principal = testPrincipal({ userId: 1, orgId: 1, canAccessPhi: false })
      req.audit = { log: audit } as never
      next()
    })
    app.use(
      '/api/bullseye',
      createBullseyeRouter({} as DataSource, {
        getBullseyeDefaultChart: async () => ({ rings: 2, breakpoints: [4, 9] }),
      }),
    )
    const res = await request(app).get('/api/bullseye/defaults').timeout(3000)
    expect(res.status).toBe(403)
    expect(audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'AUTHZ_FORBIDDEN' }),
      expect.anything(),
    )
  })

  it('returns the chart for a simulator grant and does not audit success', async () => {
    const audit = vi.fn().mockResolvedValue(undefined)
    mockResolve.mockResolvedValue({
      features: ['bullseye.simulator'],
      decisions: { 'bullseye.simulator': { granted: true } },
    })
    const app = express()
    app.use((req, _res, next) => {
      req.principal = testPrincipal({ userId: 1, orgId: 1, canAccessPhi: true })
      req.audit = { log: audit } as never
      next()
    })
    app.use(
      '/api/bullseye',
      createBullseyeRouter({} as DataSource, {
        getBullseyeDefaultChart: async () => ({ rings: 2, breakpoints: [4, 9] }),
      }),
    )
    const res = await request(app).get('/api/bullseye/defaults').timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ chart: { rings: 2, breakpoints: [4, 9] } })
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(audit).not.toHaveBeenCalled()
  })

  it('returns the chart for a viewer grant', async () => {
    mockResolve.mockResolvedValue({
      features: ['bullseye.viewer'],
      decisions: { 'bullseye.viewer': { granted: true } },
    })
    const res = await request(appWith(testPrincipal({ userId: 1, orgId: 1, canAccessPhi: true })))
      .get('/api/bullseye/defaults')
      .timeout(3000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ chart: { rings: 2, breakpoints: [4, 9] } })
    expect(res.headers['cache-control']).toBe('private, no-store')
  })
})
