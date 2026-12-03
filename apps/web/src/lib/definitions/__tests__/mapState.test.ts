import type { DefinitionsListResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAP_FILTER_STATE,
  computeMapView,
  matchesDefinitionSearch,
  parseMapSearchParams,
  toMapSearchParams,
  type MapFilterState,
} from '../mapState'

const sampleResponse: DefinitionsListResponse = {
  definitionVersion: 4,
  items: [
    {
      id: 'rule.active-line',
      kind: 'rule',
      version: 1,
      label: 'Active invoice line',
      unit: 'none',
      axis: 'none',
      plainLanguage: 'Line is active.',
      inputs: [],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'line',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp', 'financial'],
    },
    {
      id: 'datapoint.sale',
      kind: 'datapoint',
      version: 1,
      label: 'Sale',
      unit: 'count',
      axis: 'billed',
      plainLanguage: 'Qualifying hearing-aid sale.',
      inputs: ['rule.active-line'],
      fields: ['VcpPlannerActualsResponse.closeRateActual'],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'provisional-pending-sme',
      surfaces: ['vcp'],
    },
    {
      id: 'vcp.close-rate',
      kind: 'kpi',
      version: 1,
      label: 'Close rate',
      unit: 'percent',
      axis: 'booked',
      plainLanguage: 'Share of new patients with a hearing-aid sale.',
      inputs: ['datapoint.sale'],
      fields: ['ArchimedesInputs.closeRate'],
      bucketDate: 'visit',
      completionClock: 'civil',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'provisional-pending-sme',
      surfaces: ['vcp'],
      kpi: {
        domain: 'conversion',
        kpiClass: 'lagging',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'ratio',
        poolingNotes: 'Pooled ratio.',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
    {
      id: 'financial.refunds',
      kind: 'kpi',
      version: 1,
      label: 'Refunds',
      unit: 'cents',
      axis: 'none',
      plainLanguage: 'Cash refunds issued.',
      inputs: ['rule.active-line'],
      fields: ['FinancialMonthToDateTotals.refundsCents'],
      bucketDate: 'paid_at',
      completionClock: 'central',
      grain: 'payment',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['financial'],
      kpi: {
        domain: 'cash',
        kpiClass: 'lagging',
        direction: 'lowerIsBetter',
        lowerIsBetter: true,
        poolingKind: 'sum',
        poolingNotes: '',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
  ],
  focusSets: [
    {
      id: 'performance-4-5',
      label: 'Performance 4-5',
      side: 'business',
      items: [
        {
          rank: 2,
          label: 'Help rate',
          ids: ['vcp.close-rate'],
          note: 'New-patient conversion.',
        },
      ],
    },
    {
      id: 'care-4-5',
      label: 'Care 4-5',
      side: 'clinical',
      items: [{ rank: 1, label: 'Patient satisfaction', ids: [], note: 'Not yet defined.' }],
    },
  ],
}

describe('mapState', () => {
  it('strictly intersects focus closure with kind, surface, domain, and review filters, highlights visible search matches without hiding, and counts search matches over the whole catalog', () => {
    // Default focus (performance-4-5) includes vcp.close-rate + datapoint.sale + rule.active-line (excludes financial.refunds)
    const defaultView = computeMapView(sampleResponse, DEFAULT_MAP_FILTER_STATE, null, false)
    expect([...defaultView.visibleIds].sort()).toEqual([
      'datapoint.sale',
      'rule.active-line',
      'vcp.close-rate',
    ])
    expect(defaultView.edges).toHaveLength(2)

    // Strict intersection with kind=rule keeps only rule.active-line (does not re-expand outside intersection)
    const ruleOnly = computeMapView(
      sampleResponse,
      { ...DEFAULT_MAP_FILTER_STATE, kind: 'rule' },
      null,
      false,
    )
    expect([...ruleOnly.visibleIds]).toEqual(['rule.active-line'])
    expect(ruleOnly.columns.kpi).toHaveLength(0)
    expect(ruleOnly.columns.datapoint).toHaveLength(0)
    expect(ruleOnly.columns.rule).toHaveLength(1)

    // Strict intersection with surface=financial within performance-4-5 keeps only rule.active-line
    const financialInPerf = computeMapView(
      sampleResponse,
      { ...DEFAULT_MAP_FILTER_STATE, surface: 'financial' },
      null,
      false,
    )
    expect([...financialInPerf.visibleIds]).toEqual(['rule.active-line'])

    // Domain + review intersection
    const convProvisional = computeMapView(
      sampleResponse,
      { ...DEFAULT_MAP_FILTER_STATE, domain: 'conversion', review: 'provisional-pending-sme' },
      null,
      false,
    )
    expect([...convProvisional.visibleIds]).toEqual(['vcp.close-rate'])

    // Search highlights without hiding, and counts across the whole catalog (including financial.refunds outside focus)
    const searchView = computeMapView(
      sampleResponse,
      { ...DEFAULT_MAP_FILTER_STATE, q: 'refund' },
      null,
      false,
    )
    expect(searchView.visibleItems).toHaveLength(3)
    expect([...searchView.catalogSearchMatchIds]).toEqual(['financial.refunds'])
  })

  it('round-trips non-default filter and search state through URL search params', () => {
    expect(toMapSearchParams(DEFAULT_MAP_FILTER_STATE).toString()).toBe('')
    expect(parseMapSearchParams(new URLSearchParams(''))).toEqual(DEFAULT_MAP_FILTER_STATE)

    const custom: MapFilterState = {
      focus: 'all',
      kind: 'rule',
      surface: 'financial',
      domain: 'cash',
      review: 'provisional-pending-sme',
      q: 'invoice',
    }
    const serialized = toMapSearchParams(custom)
    expect(serialized.toString()).toBe(
      'focus=all&kind=rule&surface=financial&domain=cash&review=provisional-pending-sme&q=invoice',
    )
    expect(parseMapSearchParams(serialized)).toEqual(custom)

    // Unknown/invalid params fall back cleanly to defaults
    const invalid = parseMapSearchParams(
      new URLSearchParams('focus=bogus&kind=nope&surface=bad&domain=xyz&review=invalid'),
    )
    expect(invalid).toEqual(DEFAULT_MAP_FILTER_STATE)
  })

  it('falls back to all definitions only when response.focusSets omits the requested focus set', () => {
    const rollingDeployResponse: DefinitionsListResponse = {
      definitionVersion: 4,
      items: sampleResponse.items,
      focusSets: [],
    }
    const view = computeMapView(rollingDeployResponse, DEFAULT_MAP_FILTER_STATE, null, false)
    expect(view.effectiveFocus).toBe('all')
    expect(view.activeFocusSet).toBeNull()
    expect(view.isEmptyFocusSet).toBe(false)
    expect(view.visibleItems).toHaveLength(sampleResponse.items.length)
  })

  it('stays on performance-4-5 when performance-4-5 exists with all empty item ids', () => {
    const allEmptyPerfResponse: DefinitionsListResponse = {
      definitionVersion: 4,
      items: sampleResponse.items,
      focusSets: [
        {
          id: 'performance-4-5',
          label: 'Performance 4-5',
          side: 'business',
          items: [
            { rank: 1, label: 'Available new', ids: [], note: 'Not yet defined.' },
            { rank: 2, label: 'Help rate', ids: [], note: 'Not yet defined.' },
            { rank: 3, label: 'Repurchase', ids: [], note: 'Not yet defined.' },
            { rank: 4, label: 'ATP', ids: [], note: 'Not yet defined.' },
            { rank: 5, label: 'Capacity', ids: [], note: 'Not yet defined.' },
          ],
        },
      ],
    }
    const view = computeMapView(allEmptyPerfResponse, DEFAULT_MAP_FILTER_STATE, null, false)
    expect(view.effectiveFocus).toBe('performance-4-5')
    expect(view.activeFocusSet?.id).toBe('performance-4-5')
    expect(view.isEmptyFocusSet).toBe(true)
    expect(view.visibleItems).toHaveLength(0)
  })

  it('matches Suno source provenance columns, areas, and API fields in search', () => {
    const withSource = {
      ...sampleResponse.items[1]!,
      sources: [
        {
          origin: 'suno' as const,
          channel: 'dual' as const,
          area: 'Sales → Line Items',
          label: 'Delivered Date',
          uiContext: 'The Delivered Date dropdown on a hearing-aid line item.',
          feedKind: 'line_item' as const,
          csvColumns: ['item_delivered_at'],
          apiFields: ['GET /v1/sale-items/ → delivered_at'],
        },
      ],
    }

    expect(matchesDefinitionSearch(withSource, 'item_delivered_at')).toBe(true)
    expect(matchesDefinitionSearch(withSource, 'Sales → Line Items')).toBe(true)
    expect(matchesDefinitionSearch(withSource, 'delivered_at')).toBe(true)
    expect(matchesDefinitionSearch(withSource, 'dropdown')).toBe(false)
    expect(matchesDefinitionSearch(withSource, 'nonexistent_column')).toBe(false)
  })
})
