import { buildDefinitionGraph } from '@quiver/definitions'
import type { DefinitionListItem } from '@quiver/types'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DefinitionMetadataList } from '../DefinitionMetadataList'
import { SourceProvenanceSection } from '../SourceProvenanceSection'

const items: DefinitionListItem[] = [
  {
    id: 'rule.countable-invoice',
    kind: 'rule',
    version: 1,
    label: 'Countable invoice',
    unit: 'none',
    axis: 'none',
    plainLanguage: 'Excludes Draft and Canceled.',
    inputs: [],
    fields: [],
    bucketDate: 'issued_at',
    completionClock: 'central',
    grain: 'invoice',
    effectiveDate: '2026-10-21',
    reviewStatus: 'as-built',
    surfaces: ['vcp', 'financial'],
    sources: [
      {
        origin: 'suno',
        channel: 'nightly-csv',
        area: 'Sales → Invoice',
        label: 'Invoice Status',
        uiContext: 'The Status dropdown at the top of the Invoice form in Suno.',
        feedKind: 'sale',
        csvColumns: ['status', 'sale_discarded_at'],
        note: 'Excludes Draft and Canceled.',
      },
    ],
  },
  {
    id: 'rule.nonclinical-unit-grants',
    kind: 'rule',
    version: 1,
    label: 'Nonclinical unit grants',
    unit: 'none',
    axis: 'none',
    plainLanguage: 'Configured in Quiver.',
    inputs: [],
    fields: [],
    bucketDate: 'none',
    completionClock: 'none',
    grain: 'none',
    effectiveDate: '2026-10-21',
    reviewStatus: 'as-built',
    surfaces: ['financial'],
    sources: [
      {
        origin: 'quiver-config',
        channel: 'quiver-native',
        area: 'Quiver → Org & Access Config',
        label: 'Operating-Unit Access Grants',
      },
    ],
  },
  {
    id: 'vcp.revenue-cents',
    kind: 'kpi',
    version: 1,
    label: 'Revenue',
    unit: 'cents',
    axis: 'billed',
    plainLanguage: 'Revenue from countable invoices.',
    inputs: ['rule.countable-invoice'],
    fields: ['VcpPlannerActualsResponse.revenueCents'],
    bucketDate: 'issued_at',
    completionClock: 'central',
    grain: 'line',
    effectiveDate: '2026-10-21',
    reviewStatus: 'as-built',
    surfaces: ['vcp'],
    sources: [],
  },
]

describe('SourceProvenanceSection', () => {
  it('renders direct Suno UI context, channel badge, and CSV columns for a rule', () => {
    const graph = buildDefinitionGraph(items)
    render(<SourceProvenanceSection item={items[0]!} graph={graph} onSelectNode={() => {}} />)

    expect(screen.getByText('Where this data comes from')).toBeTruthy()
    expect(screen.getByText('Sales → Invoice · Invoice Status')).toBeTruthy()
    expect(screen.getByText('Suno · Nightly CSV')).toBeTruthy()
    expect(
      screen.getByText('The Status dropdown at the top of the Invoice form in Suno.'),
    ).toBeTruthy()
    expect(screen.getByText('sale.csv → status, sale_discarded_at')).toBeTruthy()
  })

  it('renders derived upstream sources on a KPI with clickable links and hidden-by-filter badge', () => {
    const graph = buildDefinitionGraph(items)
    const onSelect = vi.fn()
    render(
      <SourceProvenanceSection
        item={items[2]!}
        graph={graph}
        visibleIds={new Set(['vcp.revenue-cents'])}
        onSelectNode={onSelect}
      />,
    )

    expect(screen.getByText('Suno & upstream sources (1)')).toBeTruthy()
    expect(screen.getByText('hidden by filter')).toBeTruthy()
    const viaButton = screen.getByRole('button', { name: 'Countable invoice' })
    fireEvent.click(viaButton)
    expect(onSelect).toHaveBeenCalledWith('rule.countable-invoice')
  })

  it('labels Quiver-only definitions clearly', () => {
    const graph = buildDefinitionGraph(items)
    render(<SourceProvenanceSection item={items[1]!} graph={graph} onSelectNode={() => {}} />)

    expect(screen.getByText('Quiver configuration (no Suno field)')).toBeTruthy()
    expect(screen.getByText('Quiver config')).toBeTruthy()
  })
})

describe('DefinitionMetadataList', () => {
  it('labels internal response fields as Quiver API fields', () => {
    render(<DefinitionMetadataList item={items[2]!} />)
    expect(screen.getByText('Quiver API fields')).toBeTruthy()
    expect(screen.queryByText('Fields')).toBeNull()
  })
})
