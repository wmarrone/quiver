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
    const validIds = new Set(DEFINITIONS.map((d) => d.id))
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

  it('validates every binding against definitionSourceBindingSchema (including non-empty uiContext for Suno)', () => {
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

  it('fails if any nightly-csv or dual binding references an unknown feedKind or missing SUNO_FEED_COLUMNS header', () => {
    for (const def of DEFINITIONS) {
      for (const binding of def.sources) {
        if (binding.channel !== 'nightly-csv' && binding.channel !== 'dual') continue
        if (binding.feedKind == null) continue

        const declared = SUNO_FEED_COLUMNS[binding.feedKind]
        expect(declared, `${def.id}: unknown feedKind ${binding.feedKind}`).toBeDefined()
        const declaredHeaders = new Set(declared.map((c) => c.header))

        for (const col of binding.csvColumns ?? []) {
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
  it('collects and deduplicates transitive upstream sources across multi-hop chains', () => {
    const graph = buildDefinitionGraph(DEFINITIONS)
    const upstream = graph.upstreamSourcesOf('vcp.close-rate')

    expect(upstream.length).toBeGreaterThan(0)
    // Multi-hop: vcp.close-rate -> datapoint.new-patient / datapoint.haid-sale -> rule.countable-invoice, rule.testing-appointment, etc.
    const invoiceBinding = upstream.find(
      (item) => item.source.feedKind === 'sale' && item.source.csvColumns?.includes('status'),
    )
    expect(invoiceBinding).toBeDefined()
    expect(invoiceBinding?.viaIds).toContain('rule.countable-invoice')

    // Verify deduplication: no two entries share the same (origin, area, label, feedKind, csvColumns, apiFields)
    const keys = upstream.map((item) =>
      [
        item.source.origin,
        item.source.area,
        item.source.label,
        item.source.feedKind ?? '',
        (item.source.csvColumns ?? []).join(','),
        (item.source.apiFields ?? []).join(','),
      ].join('\0'),
    )
    expect(new Set(keys).size).toBe(keys.length)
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

  it('returns only quiver-config for Quiver-only definitions', () => {
    const graph = buildDefinitionGraph(DEFINITIONS)
    const entry = graph.byId.get('rule.nonclinical-unit-grants')
    expect(entry?.sources).toHaveLength(1)
    expect(entry?.sources?.[0]?.origin).toBe('quiver-config')
    expect(graph.upstreamSourcesOf('rule.nonclinical-unit-grants')).toEqual([])
  })
})
