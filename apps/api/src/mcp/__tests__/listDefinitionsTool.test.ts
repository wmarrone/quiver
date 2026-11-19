import type { IncomingMessage, ServerResponse } from 'node:http'
import { describe, expect, it } from 'vitest'
import type { Principal } from '../../types/principal'
import { executeListDefinitions, LIST_DEFINITIONS_UNREADABLE } from '../listDefinitionsTool'

function stamp(req: IncomingMessage, slug = 'home'): void {
  ;(req as IncomingMessage & { principal?: Principal }).principal = {
    effectiveOrgId: 4,
    effectiveOrgSlug: slug,
  } as Principal
}

function respond(body: unknown, status = 200) {
  return (req: IncomingMessage, res: ServerResponse) => {
    res.statusCode = status
    res.end(JSON.stringify(body))
    return req.url
  }
}

function entry(item: {
  id: string
  kind: string
  label: string
  unit: string
  surfaces: string[]
  plainLanguage: string
}) {
  return {
    version: 1,
    axis: 'none',
    reviewStatus: 'as-built',
    inputs: [],
    fields: [],
    bucketDate: 'issued_at',
    completionClock: 'central',
    grain: 'invoice',
    effectiveDate: '2026-10-21',
    ...item,
  }
}

const catalog = {
  definitionVersion: 1,
  items: [
    entry({
      id: 'vcp.close-rate',
      kind: 'kpi',
      label: 'Close rate',
      unit: 'percent',
      surfaces: ['vcp'],
      plainLanguage: 'Share of new opportunities that close to a sale.',
    }),
    entry({
      id: 'rule.active-line',
      kind: 'rule',
      label: 'Active invoice line',
      unit: 'none',
      surfaces: ['vcp', 'financial'],
      plainLanguage: 'A line counts when it is not deactivated.',
    }),
    entry({
      id: 'financial.invoiced',
      kind: 'kpi',
      label: 'Invoiced',
      unit: 'cents',
      surfaces: ['financial'],
      plainLanguage: 'Dollars billed this month.',
    }),
  ],
}

const closeRateListed = {
  id: 'vcp.close-rate',
  kind: 'kpi',
  label: 'Close rate',
  unit: 'percent',
  axis: 'none',
  reviewStatus: 'as-built',
  surfaces: ['vcp'],
  plainLanguage: 'Share of new opportunities that close to a sale.',
}

describe('executeListDefinitions', () => {
  const base = {
    authorization: 'Bearer tok',
    remoteAddress: '203.0.113.8',
  }

  it('rejects extra keys before any composed call', async () => {
    let calls = 0
    const outcome = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { practiceSlug: 'home' },
      handle: () => {
        calls += 1
      },
    })
    expect(outcome).toEqual({
      kind: 'invalid',
      detail: 'list_definitions accepts only kind, surface, query, orgSlug, domain, and kpiClass',
    })
    expect(calls).toBe(0)
  })

  it('lists the catalog and does not send X-Org-Context', async () => {
    let header: unknown
    const outcome = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        header = req.headers['x-org-context']
        expect(req.url).toBe('/api/definitions')
        respond(catalog)(req, res)
      },
    })
    expect(header).toBeUndefined()
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    const body = outcome.body as { definitions: { id: string }[] }
    expect(body.definitions.map((item) => item.id)).toEqual([
      'vcp.close-rate',
      'rule.active-line',
      'financial.invoiced',
    ])
  })

  it('filters by kind, surface, and query together', async () => {
    const outcome = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { kind: 'kpi', surface: 'vcp', query: 'close' },
      handle: (req, res) => {
        stamp(req)
        respond(catalog)(req, res)
      },
    })
    expect(outcome.kind).toBe('ok')
    if (outcome.kind !== 'ok') return
    expect(outcome.body).toEqual({
      definitionVersion: 1,
      definitions: [closeRateListed],
    })
  })

  it('filters by surface alone and by a label query', async () => {
    const financial = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { surface: 'financial' },
      handle: (req, res) => {
        stamp(req)
        respond(catalog)(req, res)
      },
    })
    expect(financial.kind).toBe('ok')
    if (financial.kind !== 'ok') return
    expect(
      (financial.body as { definitions: { id: string }[] }).definitions.map((item) => item.id),
    ).toEqual(['rule.active-line', 'financial.invoiced'])
    const label = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { query: 'invoice line' },
      handle: (req, res) => {
        stamp(req)
        respond(catalog)(req, res)
      },
    })
    expect(label.kind).toBe('ok')
    if (label.kind !== 'ok') return
    expect(
      (label.body as { definitions: { id: string }[] }).definitions.map((item) => item.id),
    ).toEqual(['rule.active-line'])
  })

  it('returns unauthorized, denial, failure, and an unreadable list', async () => {
    const unauthorized = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (_req, res) => {
        res.statusCode = 401
        res.end('{}')
      },
    })
    expect(unauthorized).toEqual({ kind: 'unauthorized' })
    const denied = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: respond({ type: '/problems/cross-org-denied' }, 403),
    })
    expect(denied).toEqual({ kind: 'denied', principal: null })
    const forbidden = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ type: '/problems/forbidden' }, 403)(req, res)
      },
    })
    expect(forbidden).toEqual({
      kind: 'failed',
      principal: { effectiveOrgId: 4, effectiveOrgSlug: 'home' },
      body: { status: 403, problem: { type: '/problems/forbidden' } },
    })
    const bad = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ definitionVersion: 1, items: [{ id: 'vcp.close-rate' }] })(req, res)
      },
    })
    expect(bad).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    const notRecord = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond(['nope'])(req, res)
      },
    })
    expect(notRecord).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    const badRow = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ definitionVersion: 1, items: [null] })(req, res)
      },
    })
    expect(badRow).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    const badSurface = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({
          definitionVersion: 1,
          items: [{ ...catalog.items[0], surfaces: [1] }],
        })(req, res)
      },
    })
    expect(badSurface).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    const badVersion = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ definitionVersion: '1', items: catalog.items })(req, res)
      },
    })
    expect(badVersion).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    const badItems = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({ definitionVersion: 1, items: 'nope' })(req, res)
      },
    })
    expect(badItems).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    const badSurfaces = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req)
        respond({
          definitionVersion: 1,
          items: [{ ...catalog.items[0], surfaces: 'vcp' }],
        })(req, res)
      },
    })
    expect(badSurfaces).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    for (const key of ['id', 'kind', 'label', 'unit', 'axis', 'reviewStatus', 'plainLanguage']) {
      const broken = await executeListDefinitions({
        actingOrgId: null,
        effectiveActingOrgId: 1,
        ...base,
        input: {},
        handle: (req, res) => {
          stamp(req)
          respond({
            definitionVersion: 1,
            items: [{ ...catalog.items[0], [key]: 1 }],
          })(req, res)
        },
      })
      expect(broken).toEqual({ kind: 'invalid', detail: LIST_DEFINITIONS_UNREADABLE })
    }
  })

  it('reads an omitted input and rejects a missing principal', async () => {
    const omitted = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: undefined,
      handle: (req, res) => {
        stamp(req)
        respond(catalog)(req, res)
      },
    })
    expect(omitted.kind).toBe('ok')
    const noPrincipal = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: respond(catalog),
    })
    expect(noPrincipal).toEqual({ kind: 'internal' })
    const blankSlug = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: {},
      handle: (req, res) => {
        stamp(req, '')
        respond(catalog)(req, res)
      },
    })
    expect(blankSlug).toEqual({ kind: 'internal' })
  })

  it('filters KPIs by domain or class and rejects a conflicting kind', async () => {
    const kpi = {
      domain: 'revenue',
      kpiClass: 'lagging',
      direction: 'higherIsBetter',
      lowerIsBetter: false,
      poolingKind: 'sum',
      poolingNotes: 'Sum the cents.',
      historySource: 'monthly-snapshot',
      alignmentNotice: null,
    }
    const withKpi = {
      definitionVersion: 1,
      items: [
        { ...catalog.items[0], kpi: { ...kpi, domain: 'conversion', kpiClass: 'leading' } },
        catalog.items[1],
        { ...catalog.items[2], kpi },
      ],
    }
    let calls = 0
    const conflict = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { kind: 'rule', domain: 'revenue' },
      handle: () => {
        calls += 1
      },
    })
    expect(conflict).toEqual({
      kind: 'invalid',
      detail: 'list_definitions accepts only kind, surface, query, orgSlug, domain, and kpiClass',
    })
    expect(calls).toBe(0)
    const listed = await executeListDefinitions({
      actingOrgId: null,
      effectiveActingOrgId: 1,
      ...base,
      input: { domain: 'revenue' },
      handle: (req, res) => {
        stamp(req)
        respond(withKpi)(req, res)
      },
    })
    expect(listed.kind).toBe('ok')
    if (listed.kind !== 'ok') return
    const definitions = (listed.body as { definitions: Array<Record<string, unknown>> }).definitions
    expect(definitions.map((item) => item.id)).toEqual(['financial.invoiced'])
    expect(definitions[0]).toMatchObject({
      kind: 'kpi',
      domain: 'revenue',
      kpiClass: 'lagging',
      direction: 'higherIsBetter',
      lowerIsBetter: false,
      poolingKind: 'sum',
    })
    expect(definitions[0]).not.toHaveProperty('helpText')
    expect(definitions[0]).not.toHaveProperty('poolingNotes')
    expect(definitions[0]).not.toHaveProperty('historySource')
  })
})
