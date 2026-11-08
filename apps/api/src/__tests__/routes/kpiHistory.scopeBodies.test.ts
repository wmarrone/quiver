import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createVcpRouter } from '../../routes/vcp'
import { testPrincipal } from '../testPrincipal'

const mockResolveFeatures = vi.hoisted(() => vi.fn())
const mockLoad = vi.hoisted(() => vi.fn())
const mockResolveScope = vi.hoisted(() => vi.fn())
const mockRead = vi.hoisted(() => vi.fn())

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolveFeatures(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

vi.mock('../../services/kpiHistory/kpiHistoryScopeService', () => ({
  loadKpiHistoryMembership: (...args: unknown[]) => mockLoad(...args),
  resolveKpiHistoryScope: (...args: unknown[]) => mockResolveScope(...args),
}))

vi.mock('../../services/kpiHistory/kpiHistoryReadService', () => ({
  readKpiHistory: (...args: unknown[]) => mockRead(...args),
}))

function appFor(partial: Parameters<typeof testPrincipal>[0]) {
  mockResolveFeatures.mockResolvedValue({
    features: ['vcp.calculator'],
    decisions: { 'vcp.calculator': { granted: true, visible: true } },
  })
  const app = express()
  app.use((req, _res, next) => {
    req.principal = testPrincipal(partial)
    req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    next()
  })
  app.use('/api/vcp', createVcpRouter({} as DataSource))
  return app
}

describe('KPI history not-found bodies', () => {
  beforeEach(() => {
    mockLoad.mockReset()
    mockResolveScope.mockReset()
    mockRead.mockReset()
    mockLoad.mockResolvedValue({
      options: [],
      defaultScope: null,
      viewIsPractice: true,
      tree: { orgIds: [1], parentByPracticeId: new Map() },
    })
    mockRead.mockResolvedValue({ months: [], scope: { values: {}, yoy: {} } })
  })

  it('uses one not-found body for a missing portfolio, an unknown slug, and zero reach', async () => {
    const missingPortfolio = await request(appFor({ userId: 1, orgId: 1, orgType: 1 })).get(
      '/api/vcp/kpi-history',
    )
    mockResolveScope.mockResolvedValue({ ok: false, code: 'not_found' })
    const unknown = await request(appFor({ userId: 1, orgId: 1 })).get(
      '/api/vcp/kpi-history?scopeKind=practice&scopeSlug=missing',
    )
    mockResolveScope.mockResolvedValue({ ok: false, code: 'out_of_unit' })
    const ungranted = await request(appFor({ userId: 1, orgId: 1 })).get(
      '/api/vcp/kpi-history?scopeKind=location&scopeSlug=other-clinic',
    )
    expect(missingPortfolio.status).toBe(404)
    expect(unknown.status).toBe(404)
    expect(ungranted.status).toBe(404)
    expect(unknown.body).toEqual(missingPortfolio.body)
    expect(ungranted.body).toEqual(missingPortfolio.body)
  })

  it('returns history when the caller cannot see PHI, and a GET does not write', async () => {
    mockResolveScope.mockResolvedValue({
      ok: true,
      kind: 'organization',
      slug: 'hold',
      label: 'Hold',
      practiceIds: [1],
      locationIds: null,
    })
    const res = await request(appFor({ userId: 1, orgId: 1, canAccessPhi: false })).get(
      '/api/vcp/kpi-history',
    )
    expect(res.status).toBe(200)
    expect(mockRead).toHaveBeenCalled()
    const controller = readFileSync(
      join(__dirname, '../../controllers/kpiHistoryController.ts'),
      'utf8',
    )
    expect(controller).not.toContain('writeMonthlyKpiHistory')
  })

  it('passes the query through the shared schema, including an omitted scope', async () => {
    mockResolveScope.mockResolvedValue({ ok: false, code: 'not_found' })
    await request(
      appFor({
        userId: 1,
        orgId: 1,
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [1],
          operatingUnitSlugs: ['unit'],
          locationIds: [5],
        },
      }),
    ).get('/api/vcp/kpi-history')
    expect(mockResolveScope).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ kind: undefined, slug: undefined }),
    )
  })
})
