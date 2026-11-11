import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createCdrRouter } from '../../routes/cdr'
import { testPrincipal } from '../testPrincipal'
import type { Principal } from '../../types/principal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const POPULATION = {
  adjustmentType: 'Staff discount',
  rowCount: 2,
  totalAmountCents: -500,
  lastSeenMonth: '2026-09',
  role: 'price_concession',
  slug: 'map-slug',
}

let exampleRows: Array<{ adjustmentType: string | null; description: string | null }> = []
const queries: string[] = []

const dataSource = {
  query: vi.fn(async (sql: string) => {
    queries.push(sql)
    if (sql.includes('LEFT(adj.description')) return exampleRows
    if (sql.includes('GROUP BY')) return [POPULATION]
    return []
  }),
  getRepository: () => ({
    findOne: vi.fn().mockResolvedValue(null),
  }),
} as unknown as DataSource

function appFor(partial: Partial<Principal> & Pick<Principal, 'userId' | 'orgId'>) {
  mockResolve.mockResolvedValue({
    features: ['org-admin.users.manage'],
    decisions: { 'org-admin.users.manage': { granted: true, visible: true } },
  })
  const log = vi.fn().mockResolvedValue(undefined)
  const app = express()
  app.use((req, _res, next) => {
    req.principal = testPrincipal(partial)
    req.audit = { log } as never
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
    }),
  )
  return { app, log }
}

const phiCaller = { userId: 7, orgId: 4, effectiveOrgId: 4, canAccessPhi: true }

describe('GET /api/cdr/adjustment-type-mappings examples', () => {
  beforeEach(() => {
    queries.length = 0
    exampleRows = []
    mockResolve.mockReset()
  })

  it('returns one truncated example and one sample-read audit for a PHI caller', async () => {
    const grapheme = 'e\u0301'
    const description = grapheme.repeat(121)
    exampleRows = [{ adjustmentType: 'Staff discount', description }]
    const { app, log } = appFor({ ...phiCaller, actingAsUserId: 42 })
    const res = await request(app).get('/api/cdr/adjustment-type-mappings')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(res.body.rows[0].example).toBe(`${grapheme.repeat(119)}…`)
    expect(queries.some((sql) => sql.includes('LEFT(adj.description, 480)'))).toBe(true)
    expect(log).toHaveBeenCalledOnce()
    const [event, principal] = log.mock.calls[0] as [
      { action: string; resourceType: string; details: Record<string, unknown> },
      { actingAsUserId: number | null },
    ]
    expect(event.action).toBe('cdr_adjustment_type_mapping.sample_read')
    expect(event.resourceType).toBe('org')
    expect(event.details).toEqual({ typeCount: 1, examplesReturned: 1 })
    expect(JSON.stringify(event.details)).not.toContain(grapheme)
    expect(principal.actingAsUserId).toBe(42)
    expect(JSON.stringify(res.body)).not.toContain(description)
  })

  it('keeps a 120-grapheme example intact', async () => {
    const grapheme = 'e\u0301'
    const description = grapheme.repeat(120)
    exampleRows = [{ adjustmentType: 'Staff discount', description }]
    const { app } = appFor(phiCaller)
    const res = await request(app).get('/api/cdr/adjustment-type-mappings')
    expect(res.status).toBe(200)
    expect(res.body.rows[0].example).toBe(description)
  })

  it('does not query descriptions or write a sample-read when the caller cannot see PHI', async () => {
    exampleRows = [{ adjustmentType: 'Staff discount', description: 'Front desk courtesy' }]
    const { app, log } = appFor({ ...phiCaller, canAccessPhi: false })
    const res = await request(app).get('/api/cdr/adjustment-type-mappings')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(res.body.rows[0].example).toBeNull()
    expect(queries.some((sql) => sql.includes('adj.description'))).toBe(false)
    expect(log).not.toHaveBeenCalled()
  })

  it('hides examples for a stakeholder session and an investor-home session', async () => {
    exampleRows = [{ adjustmentType: 'Staff discount', description: 'Front desk courtesy' }]
    const stakeholder = appFor({ ...phiCaller, stakeholderEntry: true })
    const investor = appFor({
      ...phiCaller,
      homeOrgType: ORG_TYPE_BY_KEY.get('investor')!.code,
    })
    const bearer = appFor({
      ...phiCaller,
      authn: {
        method: 'assistant_bearer',
        grantId: 1,
        grantSlug: 'grant',
        oauthClientId: 'client',
        via: 'direct',
      },
    })
    for (const { app, log } of [stakeholder, investor, bearer]) {
      queries.length = 0
      const res = await request(app).get('/api/cdr/adjustment-type-mappings')
      expect(res.status).toBe(200)
      expect(res.body.rows[0].example).toBeNull()
      expect(queries.some((sql) => sql.includes('adj.description'))).toBe(false)
      expect(log).not.toHaveBeenCalled()
    }
  })

  it('skips the description query when the poll asks for no examples', async () => {
    exampleRows = [{ adjustmentType: 'Staff discount', description: 'Front desk courtesy' }]
    const { app, log } = appFor(phiCaller)
    const res = await request(app).get('/api/cdr/adjustment-type-mappings?examples=0')
    expect(res.status).toBe(200)
    expect(res.body.rows[0].example).toBeNull()
    expect(queries.some((sql) => sql.includes('adj.description'))).toBe(false)
    expect(log).not.toHaveBeenCalled()
  })

  it('writes no sample-read when the population has no example text', async () => {
    exampleRows = []
    const { app, log } = appFor(phiCaller)
    const res = await request(app).get('/api/cdr/adjustment-type-mappings')
    expect(res.status).toBe(200)
    expect(res.body.rows[0].example).toBeNull()
    expect(queries.some((sql) => sql.includes('LEFT(adj.description, 480)'))).toBe(true)
    expect(log).not.toHaveBeenCalled()
  })

  it('nulls every example when the sample-read audit cannot be written', async () => {
    const description = 'Front desk courtesy that must stay out of the log'
    exampleRows = [{ adjustmentType: 'Staff discount', description }]
    const { app, log } = appFor(phiCaller)
    log.mockRejectedValue(new Error('audit down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const res = await request(app).get('/api/cdr/adjustment-type-mappings')
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(res.body.rows[0].example).toBeNull()
    const logged = error.mock.calls.map((call) => call.map(String).join(' ')).join('\n')
    expect(logged).not.toContain(description)
    error.mockRestore()
  })
})
