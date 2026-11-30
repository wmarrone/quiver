import type { FocusSet } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import { DEFINITIONS } from '../catalog.js'
import { FOCUS_SETS } from '../focusSets.js'
import {
  buildDefinitionGraph,
  deriveFocusItemBadgeStatus,
  focusMembershipsById,
  focusSetClosure,
  orderColumnNodes,
  sameKindDepths,
  type DefinitionGraphNode,
} from '../graph.js'

const syntheticNodes: readonly DefinitionGraphNode[] = [
  { id: 'rule.root', kind: 'rule', label: 'Root rule', inputs: [], reviewStatus: 'as-built' },
  {
    id: 'rule.child',
    kind: 'rule',
    label: 'Child rule',
    inputs: ['rule.root'],
    reviewStatus: 'provisional-pending-sme',
  },
  {
    id: 'rule.reverse',
    kind: 'rule',
    label: 'Rule depending on datapoint',
    inputs: ['datapoint.base'],
    reviewStatus: 'as-built',
  },
  {
    id: 'datapoint.zero-a',
    kind: 'datapoint',
    label: 'Zero-input datapoint A',
    inputs: [],
    reviewStatus: 'as-built',
  },
  {
    id: 'datapoint.zero-b',
    kind: 'datapoint',
    label: 'Zero-input datapoint B',
    inputs: [],
    reviewStatus: 'sme-approved',
  },
  {
    id: 'datapoint.base',
    kind: 'datapoint',
    label: 'Base datapoint',
    inputs: ['rule.child', 'rule.missing-ignored'],
    reviewStatus: 'as-built',
  },
  {
    id: 'datapoint.derived',
    kind: 'datapoint',
    label: 'Derived datapoint',
    inputs: ['datapoint.base', 'datapoint.zero-a'],
    reviewStatus: 'as-built',
  },
  {
    id: 'vcp.kpi-a',
    kind: 'kpi',
    label: 'Alpha KPI',
    inputs: ['datapoint.base', 'rule.root'],
    reviewStatus: 'sme-approved',
  },
  {
    id: 'vcp.kpi-b',
    kind: 'kpi',
    label: 'Beta KPI',
    inputs: ['vcp.kpi-a', 'datapoint.derived', 'rule.reverse'],
    reviewStatus: 'as-built',
  },
]

describe('definition dependency graph', () => {
  it('walks transitive upstream and downstream across kpi-to-kpi, rule-to-rule, column-skipping kpi-to-rule, and reverse rule-to-datapoint edges', () => {
    const graph = buildDefinitionGraph(syntheticNodes)

    expect(graph.directInputs('datapoint.base').map((n) => n.id)).toEqual(['rule.child'])
    expect(graph.directDependents('datapoint.base').map((n) => n.id)).toEqual([
      'datapoint.derived',
      'rule.reverse',
      'vcp.kpi-a',
    ])

    expect([...graph.upstreamOf('vcp.kpi-b')].sort()).toEqual([
      'datapoint.base',
      'datapoint.derived',
      'datapoint.zero-a',
      'rule.child',
      'rule.reverse',
      'rule.root',
      'vcp.kpi-a',
    ])

    expect([...graph.downstreamOf('rule.root')].sort()).toEqual([
      'datapoint.base',
      'datapoint.derived',
      'rule.child',
      'rule.reverse',
      'vcp.kpi-a',
      'vcp.kpi-b',
    ])

    const impact = graph.downstreamImpact('rule.root')
    expect(impact.kpis.map((k) => k.id)).toEqual(['vcp.kpi-a', 'vcp.kpi-b'])
    expect(impact.otherCount).toBe(4)

    expect(graph.provisionalUpstreamOf('vcp.kpi-b').map((n) => n.id)).toEqual(['rule.child'])
    expect(graph.provisionalUpstreamOf('rule.root')).toEqual([])

    const depths = sameKindDepths(syntheticNodes)
    expect(depths.get('rule.root')).toBe(0)
    expect(depths.get('rule.child')).toBe(1)
    expect(depths.get('vcp.kpi-a')).toBe(0)
    expect(depths.get('vcp.kpi-b')).toBe(1)

    const kpis = syntheticNodes.filter((n) => n.kind === 'kpi')
    expect(orderColumnNodes(kpis, depths, new Set(['vcp.kpi-b'])).map((n) => n.id)).toEqual([
      'vcp.kpi-b',
      'vcp.kpi-a',
    ])
    expect(orderColumnNodes(kpis, depths, new Set()).map((n) => n.id)).toEqual([
      'vcp.kpi-a',
      'vcp.kpi-b',
    ])
  })

  it('handles zero-input datapoints in synthetic fixtures and on live master (datapoint.adjustment; provider-hours-* trace to rule.ehr-staff-provider per Q3 ruling)', () => {
    const syntheticGraph = buildDefinitionGraph(syntheticNodes)
    expect(syntheticGraph.directInputs('datapoint.zero-a')).toEqual([])
    expect(syntheticGraph.upstreamOf('datapoint.zero-a').size).toBe(0)
    expect(syntheticGraph.directInputs('datapoint.zero-b')).toEqual([])
    expect(syntheticGraph.upstreamOf('datapoint.zero-b').size).toBe(0)

    const liveGraph = buildDefinitionGraph(DEFINITIONS)
    const zeroInputDatapoints = DEFINITIONS.filter(
      (d) => d.kind === 'datapoint' && liveGraph.directInputs(d.id).length === 0,
    ).map((d) => d.id)
    expect(zeroInputDatapoints).toEqual(['datapoint.adjustment'])
    expect(liveGraph.upstreamOf('datapoint.adjustment').size).toBe(0)

    expect(liveGraph.directInputs('datapoint.provider-hours-available').map((d) => d.id)).toEqual([
      'rule.ehr-staff-provider',
    ])
    expect(liveGraph.directInputs('datapoint.provider-hours-used').map((d) => d.id)).toEqual([
      'rule.ehr-staff-provider',
    ])
  })

  it('computes 33 downstream KPIs for rule.countable-invoice on the master catalog', () => {
    const liveGraph = buildDefinitionGraph(DEFINITIONS)
    const impact = liveGraph.downstreamImpact('rule.countable-invoice')
    expect(impact.kpis).toHaveLength(33)
  })

  it('computes exact live-catalog closure for all five confirmed Performance 4-5 KPIs (31 definitions, 46 edges) and terminates safely on cyclic synthetic graphs', () => {
    const liveGraph = buildDefinitionGraph(DEFINITIONS)
    const performance = FOCUS_SETS.find((set) => set.id === 'performance-4-5')!
    const closure = focusSetClosure(performance, liveGraph)

    expect(closure.size).toBe(31)
    const closedNodes = DEFINITIONS.filter((d) => closure.has(d.id))
    expect(closedNodes.filter((d) => d.kind === 'kpi')).toHaveLength(8)
    expect(closedNodes.filter((d) => d.kind === 'datapoint')).toHaveLength(12)
    expect(closedNodes.filter((d) => d.kind === 'rule')).toHaveLength(11)

    let edgeCount = 0
    for (const node of closedNodes) {
      for (const inputId of node.inputs) {
        if (closure.has(inputId)) edgeCount += 1
      }
    }
    expect(edgeCount).toBe(46)

    const cyclic: readonly DefinitionGraphNode[] = [
      { id: 'rule.a', kind: 'rule', label: 'A', inputs: ['rule.b'] },
      { id: 'rule.b', kind: 'rule', label: 'B', inputs: ['rule.a'] },
    ]
    const cyclicGraph = buildDefinitionGraph(cyclic)
    expect([...cyclicGraph.upstreamOf('rule.a')]).toEqual(['rule.b'])
    expect([...cyclicGraph.downstreamOf('rule.a')]).toEqual(['rule.b'])
    expect(sameKindDepths(cyclic).get('rule.a')).toBe(1)
  })

  it('derives focus-item badge status from KPI reviewStatus for as-built, provisional-pending-sme, sme-approved, empty ids, and mixed-status items (least-reviewed wins)', () => {
    const nodes: readonly DefinitionGraphNode[] = [
      {
        id: 'vcp.prov',
        kind: 'kpi',
        label: 'Prov',
        inputs: [],
        reviewStatus: 'provisional-pending-sme',
      },
      { id: 'vcp.built', kind: 'kpi', label: 'Built', inputs: [], reviewStatus: 'as-built' },
      { id: 'vcp.sme', kind: 'kpi', label: 'SME', inputs: [], reviewStatus: 'sme-approved' },
    ]
    const graph = buildDefinitionGraph(nodes)

    expect(deriveFocusItemBadgeStatus([], graph.byId)).toBe('not-yet-defined')
    expect(deriveFocusItemBadgeStatus(['vcp.missing'], graph.byId)).toBe('not-yet-defined')
    expect(deriveFocusItemBadgeStatus(['vcp.prov'], graph.byId)).toBe('provisional-pending-sme')
    expect(deriveFocusItemBadgeStatus(['vcp.built'], graph.byId)).toBe('as-built')
    expect(deriveFocusItemBadgeStatus(['vcp.sme'], graph.byId)).toBe('sme-approved')

    // Mixed-status least-reviewed tie-break: provisional < as-built < sme-approved
    expect(deriveFocusItemBadgeStatus(['vcp.sme', 'vcp.prov'], graph.byId)).toBe(
      'provisional-pending-sme',
    )
    expect(deriveFocusItemBadgeStatus(['vcp.sme', 'vcp.built'], graph.byId)).toBe('as-built')
    expect(deriveFocusItemBadgeStatus(['vcp.built', 'vcp.prov', 'vcp.sme'], graph.byId)).toBe(
      'provisional-pending-sme',
    )

    const sampleSets: FocusSet[] = [
      {
        id: 'performance-4-5',
        label: 'Performance 4-5',
        side: 'business',
        items: [{ rank: 1, label: 'Mixed', ids: ['vcp.sme', 'vcp.built'], note: 'Mixed item' }],
      },
    ]
    const memberships = focusMembershipsById(sampleSets, graph.byId)
    expect(memberships.get('vcp.sme')).toEqual([
      {
        focusSetId: 'performance-4-5',
        focusSetLabel: 'Performance 4-5',
        rank: 1,
        itemLabel: 'Mixed',
        badgeStatus: 'as-built',
        note: 'Mixed item',
      },
    ])
  })
})
