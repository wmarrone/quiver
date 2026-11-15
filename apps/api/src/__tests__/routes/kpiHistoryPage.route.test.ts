import { createHash } from 'node:crypto'
import express from 'express'
import request from 'supertest'
import { REMOVED_DEFINITION_IDS } from '@quiver/definitions'
import type { KpiHistoryResponse } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { KpiHistoryCatalog } from '../../services/kpiHistory/kpiHistoryTree'
import {
  encodeKpiHistoryCursor,
  kpiHistoryMacMaterial,
  signKpiHistoryMac,
} from '../../services/kpiHistory/kpiHistoryCursor'
import { historyMonths } from '../../services/kpiHistory/kpiHistoryReadService'
import { serveKpiHistory } from '../../services/kpiHistory/kpiHistoryServe'
import { resolveEffectiveFeatures } from '../../services/featureAccess/resolveEffectiveFeatures'
import { createVcpRouter } from '../../routes/vcp'
import { testPrincipal } from '../testPrincipal'

const membership = vi.hoisted(() => vi.fn())
const readHistory = vi.hoisted(() => vi.fn())

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: vi.fn(async () => ({
    features: ['vcp.planner'],
    decisions: { 'vcp.planner': { granted: true, visible: true } },
  })),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

vi.mock('../../services/kpiHistory/kpiHistoryScopeService', () => ({
  loadKpiHistoryMembership: (...args: unknown[]) => membership(...args),
}))

vi.mock('../../services/kpiHistory/kpiHistoryReadService', async (importOriginal) => {
  /* eslint-disable @typescript-eslint/consistent-type-imports -- vitest importOriginal typing */
  const actual =
    await importOriginal<typeof import('../../services/kpiHistory/kpiHistoryReadService')>()
  /* eslint-enable @typescript-eslint/consistent-type-imports */
  return {
    ...actual,
    readKpiHistory: (...args: unknown[]) => readHistory(...args),
    earliestStoredMonth: async () => null,
  }
})

const AS_OF = new Date('2026-01-15T18:00:00.000Z')
const SECRET = 'test-session-secret'

function catalog(): KpiHistoryCatalog {
  const node = {
    id: 'practice:north',
    scopeKind: 'practice' as const,
    slug: 'north',
    label: 'North',
    parentId: null,
    inactive: false,
    slices: [{ orgId: 4, locationId: -1 }],
    childIds: [],
  }
  return {
    nodes: [
      {
        id: 'practice:north',
        kind: 'practice',
        name: 'North',
        slug: 'north',
        parentId: null,
        inactive: false,
      },
    ],
    defaultSelection: ['practice:north'],
    byId: new Map([[node.id, node]]),
  }
}

function stored() {
  return {
    months: ['2026-01'],
    scope: {
      kind: 'practice',
      nodeId: 'practice:north',
      slug: 'north',
      label: 'North',
      earliestMonth: null,
      includedPracticeCount: 2,
      values: { 'vcp.revenue-cents': [{ value: 10 }] },
      yoy: { 'vcp.revenue-cents': { kind: 'relativeChange', value: 0.1 } },
      notes: { 'vcp.revenue-cents': 'sum_of_practices' },
    },
    adjustments: {
      otherTypeCount: 2,
      revenue: [{ price_concession: 1, write_off: 2, negotiated_rate: 3, other: 4 }],
      atp: [{ price_concession: 1, write_off: 0, negotiated_rate: 0, other: 0 }],
      privateAtp: [{ price_concession: 1, write_off: 0, negotiated_rate: 0, other: 0 }],
      tpaFit: [{ price_concession: 1, write_off: 0, negotiated_rate: 0, other: 0 }],
      tpaAddl: [{ price_concession: 1, write_off: 0, negotiated_rate: 0, other: 0 }],
    },
  }
}

const grantedFeatures = {
  features: ['vcp.planner'],
  decisions: { 'vcp.planner': { granted: true, visible: true } },
} as Awaited<ReturnType<typeof resolveEffectiveFeatures>>

function appFor(options?: {
  secret?: string
  now?: () => Date
  assistant?: boolean
  orgType?: number
  userId?: number
  effectiveOrgId?: number
  measure?: (body: KpiHistoryResponse) => number
}) {
  const app = express()
  app.use((req, _res, next) => {
    req.principal = testPrincipal({
      userId: options?.userId ?? 1,
      orgId: 1,
      effectiveOrgId: options?.effectiveOrgId,
      orgSlug: 'home',
      isAdmin: false,
      orgType: options?.orgType ?? 2,
      ...(options?.assistant
        ? {
            authn: {
              method: 'assistant_bearer' as const,
              via: 'mcp' as const,
              grantId: 1,
              grantSlug: 'g',
              oauthClientId: 'c',
            },
          }
        : {}),
    })
    req.audit = { log: vi.fn().mockResolvedValue(undefined) } as never
    next()
  })
  app.use(
    '/api/vcp',
    createVcpRouter({} as DataSource, {
      sessionSecret: options?.secret,
      measureKpiHistory: options?.measure,
      now: options?.now ?? (() => AS_OF),
    }),
  )
  return app
}

function monthKeys(includeCurrent = false): string[] {
  return historyMonths({ count: 13, includeCurrent, asOf: AS_OF }).map((month) => month.key)
}

describe('GET /api/vcp/kpi-history paging', () => {
  beforeEach(() => {
    membership.mockReset()
    membership.mockResolvedValue({ catalog: catalog() })
    readHistory.mockReset()
    readHistory.mockResolvedValue(stored())
    vi.mocked(resolveEffectiveFeatures).mockResolvedValue(grantedFeatures)
  })

  it('keeps a cookie call without pageSize or cursor unpaged', async () => {
    const res = await request(appFor()).get('/api/vcp/kpi-history')
    expect(res.status).toBe(200)
    expect(res.body).not.toHaveProperty('page')
    expect(readHistory.mock.calls[0]?.[2]).toMatchObject({ kpiIds: undefined })
  })

  it('stops a cookie pageSize on the cell budget and clamps 4001', async () => {
    const res = await request(appFor({ secret: SECRET })).get('/api/vcp/kpi-history?pageSize=20')
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.page.returnedUnits).toBe(1)
    expect(res.body.page.totalUnits).toBeGreaterThan(1)
    expect(res.body.page.nextCursor).toEqual(expect.any(String))
    const wide = await request(appFor({ secret: SECRET })).get('/api/vcp/kpi-history?pageSize=4001')
    const capped = await request(appFor({ secret: SECRET })).get(
      '/api/vcp/kpi-history?pageSize=4000',
    )
    expect(wide.status).toBe(200)
    expect(wide.body.page).toEqual(capped.body.page)
  })

  it('rejects pageSize 0, an unknown kpi, and a duplicate list', async () => {
    const zero = await request(appFor()).get('/api/vcp/kpi-history?pageSize=0')
    expect(zero.status).toBe(400)
    expect(zero.body.title).toBe('Invalid scope')
    const removedId = REMOVED_DEFINITION_IDS.find(
      (item) => item.replacement === 'vcp.revenue-cents',
    )?.id
    expect(removedId).toEqual(expect.any(String))
    const removed = await request(appFor()).get(`/api/vcp/kpi-history?kpiId=${removedId}`)
    expect(removed.status).toBe(400)
    expect(removed.body.title).toBe('Unknown kpiId')
    const duplicate = await request(appFor()).get(
      '/api/vcp/kpi-history?kpiId=vcp.revenue-cents,vcp.revenue-cents',
    )
    expect(duplicate.status).toBe(400)
    expect(duplicate.body.title).toBe('Unknown kpiId')
    expect(membership).not.toHaveBeenCalled()
  })

  it('returns adjustments and no KPI keys for an empty domain and class intersection', async () => {
    const res = await request(appFor({ secret: SECRET })).get(
      '/api/vcp/kpi-history?domain=queue&kpiClass=leading&pageSize=4000',
    )
    expect(res.status, JSON.stringify(res.body)).toBe(200)
    expect(res.body.scope.values).toEqual({})
    expect(Object.keys(res.body.adjustments).sort()).toEqual([
      'atp',
      'otherTypeCount',
      'privateAtp',
      'revenue',
      'tpaAddl',
      'tpaFit',
    ])
  })

  it('returns 500 with no history body when a continuing page has no secret', async () => {
    const res = await request(appFor()).get('/api/vcp/kpi-history?pageSize=1')
    expect(res.status).toBe(500)
    expect(res.body.title).toBe('Internal error')
    expect(res.body).not.toHaveProperty('scope')
    expect(res.body).not.toHaveProperty('page')
    expect(JSON.stringify(res.body)).not.toContain('nextCursor')
  })

  it('rejects a plain hash, an offset past the end, and a rolled month', async () => {
    const keys = monthKeys(false)
    const material = kpiHistoryMacMaterial({
      userId: 1,
      effectiveOrgId: 1,
      nodes: [],
      kpiIds: [],
      months: 13,
      endMonth: '',
      includeCurrentMonth: false,
      includeBreakdown: false,
      domain: '',
      kpiClass: '',
      pageSize: '1',
      monthKeys: keys,
      breakdownNodeIds: [],
    })
    const plain = encodeKpiHistoryCursor(1, createHash('sha256').update(material).digest())
    const forged = await request(appFor({ secret: SECRET })).get(
      `/api/vcp/kpi-history?pageSize=1&cursor=${plain}`,
    )
    expect(forged.status).toBe(400)
    expect(forged.body.title).toBe('Invalid scope')
    const past = encodeKpiHistoryCursor(10_000, signKpiHistoryMac(SECRET, material))
    readHistory.mockClear()
    membership.mockClear()
    const late = await request(appFor({ secret: SECRET })).get(
      `/api/vcp/kpi-history?pageSize=1&cursor=${past}`,
    )
    expect(late.status).toBe(400)
    expect(late.body.title).toBe('Invalid scope')
    expect(readHistory).not.toHaveBeenCalled()

    let now = AS_OF
    const clock = appFor({ secret: SECRET, now: () => now })
    const first = await request(clock).get(
      '/api/vcp/kpi-history?pageSize=1&includeCurrentMonth=true',
    )
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    const cursor = first.body.page.nextCursor as string
    now = new Date('2026-02-15T18:00:00.000Z')
    const rolled = await request(clock).get(
      `/api/vcp/kpi-history?pageSize=1&includeCurrentMonth=true&cursor=${cursor}`,
    )
    expect(rolled.status).toBe(400)
    expect(rolled.body.title).toBe('Invalid scope')
    const restarted = await request(clock).get(
      '/api/vcp/kpi-history?pageSize=1&includeCurrentMonth=true',
    )
    expect(restarted.status).toBe(200)
    now = AS_OF
    const stable = await request(clock).get(
      `/api/vcp/kpi-history?pageSize=1&includeCurrentMonth=true&cursor=${cursor}`,
    )
    expect(stable.status, JSON.stringify(stable.body)).toBe(200)
  })

  it('rejects a future end month, a cursor without a secret, and a non-string query', async () => {
    const future = await request(appFor()).get('/api/vcp/kpi-history?endMonth=2099-01')
    expect(future.status).toBe(400)
    expect(future.body.title).toBe('Invalid endMonth')
    const both = await request(appFor()).get(
      '/api/vcp/kpi-history?endMonth=2026-01&includeCurrentMonth=true',
    )
    expect(both.body.title).toBe('Invalid endMonth')
    const past = await request(appFor({ secret: SECRET })).get(
      '/api/vcp/kpi-history?endMonth=2025-06',
    )
    expect(past.status, JSON.stringify(past.body)).toBe(200)
    expect(past.body.scope.includedPracticeCount).toBe(2)
    membership.mockClear()
    const cursor = await request(appFor()).get(`/api/vcp/kpi-history?cursor=${'a'.repeat(48)}`)
    expect(cursor.status).toBe(400)
    expect(cursor.body.title).toBe('Invalid scope')
    expect(membership).not.toHaveBeenCalled()
    const principal = testPrincipal({ userId: 1, orgId: 1, orgSlug: 'home', orgType: 2 })
    const odd = await serveKpiHistory(
      {} as DataSource,
      principal,
      { pageSize: 1 },
      {
        measure: () => 1,
      },
    )
    expect(odd).toEqual({ ok: false, code: 'invalid_scope' })
    const malformed = await request(appFor()).get('/api/vcp/kpi-history?nodes=not-a-node')
    expect(malformed.status).toBe(400)
    expect(malformed.body.title).toBe('Invalid scope')
    const shaped = await request(appFor()).get('/api/vcp/kpi-history?kpiId=vcp.not-real')
    expect(shaped.status).toBe(400)
    expect(shaped.body.title).toBe('Unknown kpiId')
    const wide = await request(appFor()).get('/api/vcp/kpi-history?includeBreakdown=true')
    expect(wide.status, JSON.stringify(wide.body)).toBe(200)
    const filtered = await request(appFor()).get('/api/vcp/kpi-history?domain=revenue')
    expect(filtered.status, JSON.stringify(filtered.body)).toBe(200)
    const one = await request(appFor({ secret: SECRET })).get(
      '/api/vcp/kpi-history?kpiId=vcp.revenue-cents&pageSize=20',
    )
    expect(one.status, JSON.stringify(one.body)).toBe(200)
    expect(one.body.scope.notes).toEqual({ 'vcp.revenue-cents': 'sum_of_practices' })
  })

  it('returns not found for a network without portfolio and for an unlisted node', async () => {
    const portfolio = await request(appFor({ orgType: 1 })).get('/api/vcp/kpi-history')
    expect(portfolio.status).toBe(404)
    expect(portfolio.body.title).toBe('Not found')
    expect(membership).not.toHaveBeenCalled()
    const missing = await request(appFor({ secret: SECRET })).get(
      '/api/vcp/kpi-history?nodes=practice:missing',
    )
    expect(missing.status).toBe(404)
    expect(missing.body.title).toBe('Not found')
    expect(readHistory).not.toHaveBeenCalled()
  })

  it('shrinks a page that is over the character cap and reads a later breakdown page', async () => {
    const shrunk = await request(
      appFor({ assistant: true, secret: SECRET, measure: () => 200_000 }),
    ).get('/api/vcp/kpi-history')
    expect(shrunk.status, JSON.stringify(shrunk.body)).toBe(200)
    expect(shrunk.body.page.returnedUnits).toBe(1)

    const child = {
      id: 'loc:north',
      scopeKind: 'location' as const,
      slug: 'north-clinic',
      label: 'North clinic',
      parentId: 'practice:north',
      inactive: false,
      slices: [{ orgId: 4, locationId: 9 }],
      childIds: [] as string[],
    }
    const parent = catalog().byId.get('practice:north')!
    membership.mockResolvedValue({
      catalog: {
        ...catalog(),
        nodes: [
          ...catalog().nodes,
          {
            id: 'loc:north',
            kind: 'location',
            name: 'North clinic',
            slug: 'north-clinic',
            parentId: 'practice:north',
            inactive: false,
          },
        ],
        byId: new Map([
          ['practice:north', { ...parent, scopeKind: 'organization', childIds: ['loc:north'] }],
          ['loc:north', child],
        ]),
      },
    })
    const keys = monthKeys(false)
    const material = kpiHistoryMacMaterial({
      userId: 1,
      effectiveOrgId: 1,
      nodes: [],
      kpiIds: [],
      months: 13,
      endMonth: '',
      includeCurrentMonth: false,
      includeBreakdown: true,
      domain: '',
      kpiClass: '',
      pageSize: '',
      monthKeys: keys,
      breakdownNodeIds: ['loc:north'],
    })
    const token = encodeKpiHistoryCursor(63, signKpiHistoryMac(SECRET, material))
    const later = await request(appFor({ secret: SECRET })).get(
      `/api/vcp/kpi-history?includeBreakdown=true&cursor=${token}`,
    )
    expect(later.status, JSON.stringify(later.body)).toBe(200)
    expect(later.body.scope.values).toEqual({})
    expect(later.body.scope.includedPracticeCount).toBe(1)
    expect(later.body.breakdown?.length).toBeGreaterThan(0)
  })

  it('refuses a cursor reused by another user or under another org', async () => {
    const first = await request(appFor({ secret: SECRET })).get('/api/vcp/kpi-history?pageSize=1')
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    const cursor = first.body.page.nextCursor as string
    expect(cursor).toEqual(expect.any(String))
    const otherUser = await request(appFor({ secret: SECRET, userId: 2 })).get(
      `/api/vcp/kpi-history?pageSize=1&cursor=${cursor}`,
    )
    expect(otherUser.status).toBe(400)
    expect(otherUser.body.title).toBe('Invalid scope')
    expect(otherUser.body).not.toHaveProperty('scope')
    const otherOrg = await request(appFor({ secret: SECRET, effectiveOrgId: 9 })).get(
      `/api/vcp/kpi-history?pageSize=1&cursor=${cursor}`,
    )
    expect(otherOrg.status).toBe(400)
    expect(otherOrg.body.title).toBe('Invalid scope')
    expect(otherOrg.body).not.toHaveProperty('scope')
  })

  it('refuses the next page after the feature is removed', async () => {
    const features = vi.mocked(resolveEffectiveFeatures)
    features.mockResolvedValueOnce(grantedFeatures)
    features.mockResolvedValueOnce(grantedFeatures)
    const first = await request(appFor({ secret: SECRET })).get('/api/vcp/kpi-history?pageSize=1')
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    const cursor = first.body.page.nextCursor as string
    features.mockResolvedValueOnce({
      features: [],
      decisions: {},
    } as unknown as Awaited<ReturnType<typeof resolveEffectiveFeatures>>)
    readHistory.mockClear()
    const next = await request(appFor({ secret: SECRET })).get(
      `/api/vcp/kpi-history?pageSize=1&cursor=${cursor}`,
    )
    expect(next.status).toBe(403)
    expect(next.body).not.toHaveProperty('scope')
    expect(readHistory).not.toHaveBeenCalled()
  })

  it('refuses the next page when the resolved breakdown list changes', async () => {
    const child = (id: string) => ({
      id,
      scopeKind: 'location' as const,
      slug: id.slice(4),
      label: id,
      parentId: 'practice:north',
      inactive: false,
      slices: [{ orgId: 4, locationId: 9 }],
      childIds: [] as string[],
    })
    const withChild = (id: string) => {
      const parent = catalog().byId.get('practice:north')!
      return {
        ...catalog(),
        byId: new Map([
          ['practice:north', { ...parent, childIds: [id] }],
          [id, child(id)],
        ]),
      }
    }
    membership.mockResolvedValue({ catalog: withChild('loc:one') })
    const first = await request(appFor({ secret: SECRET })).get(
      '/api/vcp/kpi-history?includeBreakdown=true&pageSize=1',
    )
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    const cursor = first.body.page.nextCursor as string
    membership.mockResolvedValue({ catalog: withChild('loc:one') })
    const same = await request(appFor({ secret: SECRET })).get(
      `/api/vcp/kpi-history?includeBreakdown=true&pageSize=1&cursor=${cursor}`,
    )
    expect(same.status, JSON.stringify(same.body)).toBe(200)
    membership.mockResolvedValue({ catalog: withChild('loc:two') })
    readHistory.mockClear()
    const shifted = await request(appFor({ secret: SECRET })).get(
      `/api/vcp/kpi-history?includeBreakdown=true&pageSize=1&cursor=${cursor}`,
    )
    expect(shifted.status).toBe(400)
    expect(shifted.body.title).toBe('Invalid scope')
    expect(shifted.body).not.toHaveProperty('scope')
    expect(readHistory).not.toHaveBeenCalled()
  })
})
