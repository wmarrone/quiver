import { describe, expect, it } from 'vitest'
import type { ApiRequester } from '../client.js'
import { createDefinitionsApi } from '../definitions.js'
import { createVcpApi } from '../vcp.js'

const history = {
  months: ['2026-01'],
  scope: {
    kind: 'practice',
    nodeId: 'practice:north',
    slug: 'north',
    label: 'North',
    earliestMonth: '2026-01',
    values: { 'vcp.revenue-cents': [{ value: 10 }] },
    yoy: { 'vcp.revenue-cents': { kind: 'relativeChange', value: 0.1 } },
  },
  page: { nextCursor: null, totalUnits: 1, returnedUnits: 1 },
}

function requester(body: unknown): {
  client: ApiRequester
  calls: Array<{ path: string; query?: Record<string, unknown> }>
} {
  const calls: Array<{ path: string; query?: Record<string, unknown> }> = []
  const client = {
    async request(_method: string, path: string, options?: { query?: Record<string, unknown> }) {
      calls.push({ path, query: options?.query })
      return body
    },
    getHttpContext() {
      throw new Error('unused')
    },
  } as ApiRequester
  return { client, calls }
}

describe('kpi history client', () => {
  it('sends the page query and parses the body', async () => {
    const { client, calls } = requester(history)
    const api = createVcpApi(client)
    const parsed = await api.getKpiHistory({
      nodes: 'practice:north',
      months: 13,
      endMonth: '2026-01',
      includeCurrentMonth: true,
      includeBreakdown: true,
      kpiId: 'vcp.revenue-cents',
      domain: 'revenue',
      kpiClass: 'lagging',
      pageSize: 4000,
      cursor: 'abc',
    })
    expect(parsed.scope.nodeId).toBe('practice:north')
    expect(calls[0]?.query).toMatchObject({
      includeCurrentMonth: 'true',
      includeBreakdown: 'true',
      domain: 'revenue',
      kpiClass: 'lagging',
      pageSize: 4000,
      cursor: 'abc',
    })
    await api.getKpiHistory({})
    expect(calls[1]?.query?.includeCurrentMonth).toBeUndefined()
    expect(calls[1]?.query?.includeBreakdown).toBeUndefined()
  })

  it('parses a definition list that includes KPI help', async () => {
    const { client } = requester({
      definitionVersion: 3,
      items: [
        {
          id: 'financial.invoiced',
          kind: 'kpi',
          version: 1,
          label: 'Invoiced',
          unit: 'cents',
          axis: 'billed',
          plainLanguage: 'Amount invoiced.',
          inputs: [],
          fields: [],
          bucketDate: 'issued_at',
          completionClock: 'issued',
          grain: 'month',
          effectiveDate: '2026-01-01',
          reviewStatus: 'as-built',
          surfaces: ['financial'],
          helpTitle: 'What Invoiced includes',
          helpText: 'Issued amounts.',
          kpi: {
            domain: 'revenue',
            kpiClass: 'lagging',
            direction: 'higherIsBetter',
            lowerIsBetter: false,
            poolingKind: 'sum',
            poolingNotes: '',
            historySource: 'monthly-snapshot',
            alignmentNotice: null,
          },
        },
      ],
    })
    const list = await createDefinitionsApi(client).list()
    expect(list.items[0]?.helpTitle).toBe('What Invoiced includes')
    expect(list.items[0]?.kpi?.direction).toBe('higherIsBetter')
  })
})
