import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { REMOVED_DEFINITION_IDS } from '@quiver/definitions'
import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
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
}))

vi.mock('../../services/kpiHistory/kpiHistoryTree', () => ({
  resolveKpiHistorySelection: (...args: unknown[]) => mockResolveScope(...args),
}))

vi.mock('../../services/kpiHistory/kpiHistoryReadService', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return {
    ...actual,
    readKpiHistory: (...args: unknown[]) => mockRead(...args),
  }
})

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
      catalog: { nodes: [], defaultSelection: [], byId: new Map() },
      viewIsPractice: true,
      tree: { orgIds: [1], parentByPracticeId: new Map() },
    })
    mockRead.mockResolvedValue({ months: [], scope: { values: {}, yoy: {} } })
  })

  it('returns 400 for a removed kpiId and does not read history', async () => {
    for (const removed of REMOVED_DEFINITION_IDS) {
      mockRead.mockClear()
      const res = await request(appFor({ userId: 1, orgId: 1 })).get(
        `/api/vcp/kpi-history?kpiId=${encodeURIComponent(removed.id)}`,
      )
      expect(res.status).toBe(400)
      expect(res.body.title).toBe('Unknown kpiId')
      expect(mockRead).not.toHaveBeenCalled()
    }
  })

  it('uses one not-found body for a missing portfolio, an unknown slug, and zero reach', async () => {
    const missingPortfolio = await request(appFor({ userId: 1, orgId: 1, orgType: 1 })).get(
      '/api/vcp/kpi-history',
    )
    mockResolveScope.mockReturnValue({ ok: false, code: 'not_found' })
    const unknown = await request(appFor({ userId: 1, orgId: 1 })).get(
      '/api/vcp/kpi-history?nodes=practice:missing',
    )
    mockResolveScope.mockReturnValue({ ok: false, code: 'not_found' })
    const ungranted = await request(appFor({ userId: 1, orgId: 1 })).get(
      '/api/vcp/kpi-history?nodes=loc:other-clinic',
    )
    expect(missingPortfolio.status).toBe(404)
    expect(unknown.status).toBe(404)
    expect(ungranted.status).toBe(404)
    expect(unknown.body).toEqual(missingPortfolio.body)
    expect(ungranted.body).toEqual(missingPortfolio.body)
  })

  it('returns history when the caller cannot see PHI, and a GET does not write', async () => {
    mockResolveScope.mockReturnValue({
      ok: true,
      scope: {
        ok: true,
        kind: 'organization',
        nodeId: 'root',
        slug: 'hold',
        label: 'Hold',
        practiceIds: [1],
        locationIds: null,
      },
      parts: [],
    })
    const res = await request(appFor({ userId: 1, orgId: 1, canAccessPhi: false })).get(
      '/api/vcp/kpi-history',
    )
    expect(res.status).toBe(200)
    expect(mockRead).toHaveBeenCalled()
    for (const file of [
      '../../controllers/kpiHistoryController.ts',
      '../../services/kpiHistory/kpiHistoryServe.ts',
      '../../services/kpiHistory/kpiHistoryPage.ts',
    ]) {
      expect(readFileSync(join(__dirname, file), 'utf8')).not.toContain('writeMonthlyKpiHistory')
    }
  })

  it('checks node grammar and the cursor before portfolio, and portfolio before membership', async () => {
    mockResolveFeatures.mockClear()
    mockLoad.mockClear()
    const malformed = await request(appFor({ userId: 1, orgId: 1, orgType: 1 })).get(
      '/api/vcp/kpi-history?nodes=not-a-node',
    )
    expect(malformed.status).toBe(400)
    expect(malformed.body.title).toBe('Invalid scope')
    expect(mockLoad).not.toHaveBeenCalled()

    const cursor = await request(appFor({ userId: 1, orgId: 1, orgType: 1 })).get(
      `/api/vcp/kpi-history?cursor=${'a'.repeat(48)}`,
    )
    expect(cursor.status).toBe(400)
    expect(cursor.body.title).toBe('Invalid scope')
    expect(mockLoad).not.toHaveBeenCalled()

    const portfolio = await request(appFor({ userId: 1, orgId: 1, orgType: 1 })).get(
      '/api/vcp/kpi-history?nodes=practice:missing',
    )
    expect(portfolio.status).toBe(404)
    expect(mockLoad).not.toHaveBeenCalled()
  })

  it('passes the query through the shared schema, including an omitted scope', async () => {
    mockResolveScope.mockReturnValue({ ok: false, code: 'not_found' })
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
    expect(mockResolveScope).toHaveBeenCalledWith(expect.anything(), undefined)
  })

  it('passes an operator grant only when the operator is not impersonating', async () => {
    const practice = ORG_TYPE_BY_KEY.get('aud_practice')!.code
    const operator = {
      userId: 1,
      orgId: 9,
      orgType: PLATFORM_ORG_TYPE_CODE,
      orgSlug: 'platform',
      isAdmin: true,
      homeIsAdmin: true,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      effectiveOrgId: 4,
      effectiveOrgType: practice,
      effectiveOrgSlug: 'practice',
    }
    await request(appFor(operator)).get('/api/vcp/kpi-history/tree')
    await request(appFor(operator)).get('/api/vcp/kpi-history')
    expect(mockLoad).toHaveBeenCalledTimes(2)
    for (const call of mockLoad.mock.calls) {
      expect(call[1]).toEqual(expect.objectContaining({ operatorGrant: true, effectiveOrgId: 4 }))
    }
    mockLoad.mockClear()
    const impersonating = { ...operator, actingAsUserId: 2, userId: 2, homeUserId: 1 }
    await request(appFor(impersonating)).get('/api/vcp/kpi-history/tree')
    await request(appFor(impersonating)).get('/api/vcp/kpi-history')
    expect(mockLoad).toHaveBeenCalledTimes(2)
    for (const call of mockLoad.mock.calls) {
      expect(call[1]).toEqual(expect.objectContaining({ operatorGrant: false }))
    }
  })
})
