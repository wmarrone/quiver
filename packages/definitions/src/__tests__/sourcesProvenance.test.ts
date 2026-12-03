import {
  SUNO_FEED_COLUMNS,
  definitionSourceBindingSchema,
  type DefinitionSourceBinding,
} from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog'
import { buildDefinitionGraph } from '../graph'
import { SOURCES_BY_DEFINITION_ID } from '../sourcesCatalog'

describe('source provenance catalog', () => {
  it('references only valid definition ids', () => {
    const validIds = new Set<string>(DEFINITIONS.map((d) => d.id))
    for (const id of Object.keys(SOURCES_BY_DEFINITION_ID)) {
      expect(validIds.has(id), `Unknown definition id in SOURCES_BY_DEFINITION_ID: ${id}`).toBe(
        true,
      )
    }
  })

  it('gives every leaf definition at least one source binding', () => {
    const leaves = DEFINITIONS.filter((d) => d.inputs.length === 0)
    expect(leaves.length).toBeGreaterThan(0)
    for (const leaf of leaves) {
      expect(
        leaf.sources.length,
        `Leaf definition ${leaf.id} must declare at least one source binding`,
      ).toBeGreaterThan(0)
    }
  })

  it('validates every binding against definitionSourceBindingSchema (including origin/channel, uiContext, and feedKind)', () => {
    for (const def of DEFINITIONS) {
      for (const binding of def.sources) {
        const parsed = definitionSourceBindingSchema.safeParse(binding)
        expect(parsed.success, `${def.id}: ${JSON.stringify(binding)}`).toBe(true)
        if (binding.origin === 'suno') {
          expect(binding.uiContext?.trim().length ?? 0, `${def.id} uiContext`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('fails if any nightly-csv or dual binding omits feedKind/csvColumns or cites a missing SUNO_FEED_COLUMNS header', () => {
    for (const def of DEFINITIONS) {
      for (const binding of def.sources) {
        if (binding.channel !== 'nightly-csv' && binding.channel !== 'dual') continue

        expect(
          binding.feedKind,
          `${def.id}: nightly-csv/dual binding must specify feedKind`,
        ).toBeDefined()
        expect(
          binding.csvColumns?.length ?? 0,
          `${def.id}: nightly-csv/dual binding must specify csvColumns`,
        ).toBeGreaterThan(0)

        const declared = SUNO_FEED_COLUMNS[binding.feedKind!]
        expect(declared, `${def.id}: unknown feedKind ${binding.feedKind}`).toBeDefined()
        const declaredHeaders = new Set(declared.map((c) => c.header))

        for (const col of binding.csvColumns!) {
          expect(
            declaredHeaders.has(col),
            `${def.id}: column "${col}" is not in SUNO_FEED_COLUMNS.${binding.feedKind}`,
          ).toBe(true)
        }
      }
    }
  })
})

describe('upstreamSourcesOf graph helper', () => {
  it('collects and deduplicates transitive upstream sources across multi-hop chains without duplicate field cards', () => {
    const graph = buildDefinitionGraph(DEFINITIONS)
    const upstream = graph.upstreamSourcesOf('vcp.close-rate')

    expect(upstream.length).toBeGreaterThan(0)
    const invoiceBinding = upstream.find(
      (item) => item.source.feedKind === 'sale' && item.source.csvColumns?.includes('status'),
    )
    expect(invoiceBinding).toBeDefined()
    expect(invoiceBinding?.viaIds).toContain('rule.countable-invoice')

    // item_returned_at + item_exchanged_at appears once with both consuming datapoints in viaIds
    const returnExchangeBindings = upstream.filter(
      (item) =>
        item.source.feedKind === 'line_item' &&
        item.source.csvColumns?.includes('item_returned_at'),
    )
    expect(returnExchangeBindings).toHaveLength(1)
    expect(returnExchangeBindings[0]?.viaIds).toEqual([
      'datapoint.close-reversal',
      'datapoint.haid-sale',
    ])
  })

  it('collects upstream sources across KPI-to-KPI edges (financial.net-delivered)', () => {
    const graph = buildDefinitionGraph(DEFINITIONS)
    const upstream = graph.upstreamSourcesOf('financial.net-delivered')

    const adjBinding = upstream.find(
      (item) => item.source.feedKind === 'adjustment' && item.source.csvColumns?.includes('type'),
    )
    expect(adjBinding).toBeDefined()
    expect(adjBinding?.viaIds).toEqual(['datapoint.adjustment'])

    const deliveryBinding = upstream.find(
      (item) =>
        item.source.feedKind === 'line_item' &&
        item.source.csvColumns?.includes('item_delivered_at'),
    )
    expect(deliveryBinding).toBeDefined()
    expect(deliveryBinding?.viaIds).toEqual(['datapoint.delivered-revenue'])
  })

  it('collects upstream sources across rule-to-rule edges (rule.serial-product-types)', () => {
    const graph = buildDefinitionGraph(DEFINITIONS)
    const upstream = graph.upstreamSourcesOf('rule.serial-product-types')

    expect(upstream).toHaveLength(1)
    expect(upstream[0]?.source.feedKind).toBe('line_item')
    expect(upstream[0]?.source.csvColumns).toEqual(['item_type'])
    expect(upstream[0]?.viaIds).toEqual(['rule.device-product-types'])
  })

  it('returns only quiver-config for a derived definition built solely on quiver-config inputs', () => {
    const quiverSource: DefinitionSourceBinding = {
      origin: 'quiver-config',
      channel: 'quiver-native',
      area: 'Quiver → Org & Access Config',
      label: 'Operating-Unit Access Grants',
    }
    const graph = buildDefinitionGraph([
      { id: 'rule.q1', kind: 'rule', label: 'Q1', inputs: [], sources: [quiverSource] },
      { id: 'dp.q2', kind: 'datapoint', label: 'Q2', inputs: ['rule.q1'], sources: [] },
      { id: 'vcp.q3', kind: 'kpi', label: 'Q3', inputs: ['dp.q2'], sources: [] },
    ])

    const upstream = graph.upstreamSourcesOf('vcp.q3')
    expect(upstream).toHaveLength(1)
    expect(upstream[0]?.source.origin).toBe('quiver-config')
    expect(upstream[0]?.viaIds).toEqual(['rule.q1'])
  })

  it('deduplicates identical bindings consumed by multiple upstream nodes and preserves all viaIds', () => {
    const sharedSource: DefinitionSourceBinding = {
      origin: 'suno',
      channel: 'nightly-csv',
      area: 'Sales → Invoice',
      label: 'Status',
      uiContext: 'The Status dropdown on the Invoice form.',
      feedKind: 'sale',
      csvColumns: ['status'],
    }
    const graph = buildDefinitionGraph([
      { id: 'rule.a', kind: 'rule', label: 'Rule A', inputs: [], sources: [sharedSource] },
      { id: 'rule.b', kind: 'rule', label: 'Rule B', inputs: [], sources: [sharedSource] },
      { id: 'dp.c', kind: 'datapoint', label: 'DP C', inputs: ['rule.a', 'rule.b'], sources: [] },
      { id: 'vcp.d', kind: 'kpi', label: 'KPI D', inputs: ['dp.c'], sources: [] },
    ])

    const upstream = graph.upstreamSourcesOf('vcp.d')
    expect(upstream).toHaveLength(1)
    expect(upstream[0]?.viaIds).toEqual(['rule.a', 'rule.b'])
  })
})
