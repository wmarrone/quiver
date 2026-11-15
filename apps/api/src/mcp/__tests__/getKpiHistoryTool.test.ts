import type { IncomingMessage } from 'node:http'
import { REMOVED_DEFINITION_IDS } from '@quiver/definitions'
import { describe, expect, it } from 'vitest'
import type { Principal } from '../../types/principal'
import { executeGetKpiHistory, GET_KPI_HISTORY_REJECTED } from '../getKpiHistoryTool'
import { KPI_HISTORY_UNREADABLE } from '../mapComposedRead'

function stamp(req: IncomingMessage): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: 'home',
  } as Principal
}

const history = {
  months: ['2026-01'],
  scope: {
    kind: 'practice',
    nodeId: 'practice:north',
    slug: 'north',
    label: 'North',
    earliestMonth: '2026-01',
    values: {
      'vcp.existing-seen-rate': [{ value: 0.5 }],
    },
    yoy: {
      'vcp.existing-seen-rate': { kind: 'percentagePoints', value: 0.1 },
    },
  },
  page: { nextCursor: null, totalUnits: 1, returnedUnits: 1 },
}

describe('executeGetKpiHistory', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
    actingOrgId: null,
    effectiveActingOrgId: 1,
  }

  it('rejects a bad argument before any composed call', async () => {
    let calls = 0
    const outcome = await executeGetKpiHistory({
      ...base,
      input: { pageSize: 10, practiceSlug: 'home' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({ kind: 'invalid', detail: GET_KPI_HISTORY_REJECTED })
    expect(calls).toBe(0)
    const removed = await executeGetKpiHistory({
      ...base,
      input: {
        kpiIds: [
          REMOVED_DEFINITION_IDS.find((item) => item.replacement === 'vcp.revenue-cents')?.id,
        ],
      },
      handle: () => {
        calls += 1
      },
    })
    expect(removed.kind).toBe('invalid')
    expect(calls).toBe(0)
    const cursor = 'x'.repeat(257)
    const longCursor = await executeGetKpiHistory({
      ...base,
      input: { cursor },
      handle: () => {
        calls += 1
      },
    })
    expect(longCursor.kind).toBe('invalid')
    expect(calls).toBe(0)
  })

  it('adds the page legend and the three audit keys', async () => {
    let url = ''
    const outcome = await executeGetKpiHistory({
      ...base,
      input: {
        nodes: ['practice:north', 'practice:south'],
        includeBreakdown: false,
        kpiIds: ['vcp.existing-seen-rate'],
      },
      handle: (req, res) => {
        stamp(req)
        url = req.url ?? ''
        expect(req.headers['x-org-context']).toBeUndefined()
        res.statusCode = 200
        res.end(JSON.stringify(history))
      },
    })
    expect(url.startsWith('/api/vcp/kpi-history?')).toBe(true)
    expect(url).toContain('nodes=practice%3Anorth%2Cpractice%3Asouth')
    expect(url).not.toContain('pageSize')
    expect(url).not.toContain('includeBreakdown')
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    const body = outcome.body as {
      kpis: Array<{ id: string; direction: string }>
      scope: { values: Record<string, unknown> }
    }
    expect(body.kpis).toEqual([
      expect.objectContaining({ id: 'vcp.existing-seen-rate', direction: 'neutral' }),
    ])
    expect(outcome.audit).toEqual({
      kpiScopeKind: 'practice',
      kpiNodeCount: 1,
      kpiMonths: 1,
    })
    const pooled = {
      ...history,
      scope: { ...history.scope, nodeId: 'practice:north,practice:south,', kind: 'practice' },
    }
    const two = await executeGetKpiHistory({
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        res.statusCode = 200
        res.end(JSON.stringify(pooled))
      },
    })
    expect(two.kind).toBe('ok')
    if (two.kind !== 'ok') return
    expect(two.audit).toMatchObject({ kpiScopeKind: 'pooled', kpiNodeCount: 2 })
  })

  it('forwards the optional query fields and reads breakdown legend ids', async () => {
    let url = ''
    const withBreakdown = {
      ...history,
      breakdown: [
        {
          ...history.scope,
          nodeId: 'loc:north',
          values: { 'vcp.revenue-cents': [{ value: 3 }] },
          yoy: { 'vcp.revenue-cents': { kind: 'relativeChange', value: 0.2 } },
        },
      ],
    }
    const outcome = await executeGetKpiHistory({
      ...base,
      input: {
        months: 3,
        endMonth: '2026-01',
        includeCurrentMonth: true,
        includeBreakdown: true,
        nodes: ['loc:north'],
        kpiIds: ['vcp.revenue-cents'],
        domain: 'revenue',
        kpiClass: 'lagging',
        cursor: 'abc',
      },
      handle: (req, res) => {
        stamp(req)
        url = req.url ?? ''
        res.statusCode = 200
        res.end(JSON.stringify(withBreakdown))
      },
    })
    expect(url).toContain('months=3')
    expect(url).toContain('endMonth=2026-01')
    expect(url).toContain('includeCurrentMonth=true')
    expect(url).toContain('domain=revenue')
    expect(url).toContain('kpiClass=lagging')
    expect(url).toContain('cursor=abc')
    expect(url).toContain('includeBreakdown=true')
    expect(url).toContain('nodes=loc%3Anorth')
    expect(url).toContain('kpiId=vcp.revenue-cents')
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    const ids = (outcome.body as { kpis: Array<{ id: string }> }).kpis.map((entry) => entry.id)
    expect(ids).toEqual(expect.arrayContaining(['vcp.revenue-cents', 'vcp.existing-seen-rate']))
    expect(ids).toHaveLength(2)
  })

  it('rejects a 200 that is not KPI history', async () => {
    const outcome = await executeGetKpiHistory({
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        res.statusCode = 200
        res.end(JSON.stringify({ months: [] }))
      },
    })
    expect(outcome).toEqual({ kind: 'invalid', detail: KPI_HISTORY_UNREADABLE })
    const denied = await executeGetKpiHistory({
      ...base,
      input: undefined,
      handle: (_req, res) => {
        res.statusCode = 401
        res.end('{}')
      },
    })
    expect(denied.kind).toBe('unauthorized')
  })
})
