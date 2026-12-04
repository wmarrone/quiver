import { FinancialKpiHelp } from '@/components/financial/FinancialKpiHelp'
import { RequireAnyFeatureLayout } from '@/routes/RequireAnyFeatureLayout'
import DefinitionsRoute from '@/routes/definitions'
import type { DefinitionsListResponse, FeatureAccessResponse } from '@quiver/types'
import { DEFINITIONS_FEATURE_KEYS } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Profiler } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const list = vi.fn()
const featureAccess = vi.fn()
let commits = 0

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({ definitions: { list } }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => featureAccess(),
}))

const catalog: DefinitionsListResponse = {
  definitionVersion: 4,
  items: [
    {
      id: 'vcp.avail-new',
      kind: 'kpi',
      version: 1,
      label: 'Available new',
      unit: 'count',
      axis: 'none',
      plainLanguage: 'Patients with a first test visit in the period.',
      inputs: ['datapoint.tested-new'],
      fields: ['cdr_visit.scheduled_at'],
      bucketDate: 'scheduled_at',
      completionClock: 'central',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'sme-approved',
      surfaces: ['vcp'],
      kpi: {
        domain: 'demand',
        kpiClass: 'leading',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'sum',
        poolingNotes: 'Sum across locations.',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
    {
      id: 'vcp.close-rate',
      kind: 'kpi',
      version: 1,
      label: 'Close rate',
      unit: 'percent',
      axis: 'billed',
      plainLanguage: 'Share of tested new patients who purchase hearing aids.',
      inputs: ['datapoint.tested-new', 'rule.active-line'],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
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
        poolingNotes: 'Pool numerator and denominator before dividing.',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
    {
      id: 'vcp.repurchase-rate',
      kind: 'kpi',
      version: 1,
      label: 'Repurchase rate',
      unit: 'percent',
      axis: 'billed',
      plainLanguage: 'Share of tested existing patients who repurchase.',
      inputs: ['rule.active-line'],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp'],
      kpi: {
        domain: 'retention',
        kpiClass: 'lagging',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'ratio',
        poolingNotes: '',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
    {
      id: 'vcp.atp',
      kind: 'kpi',
      version: 1,
      label: 'Average transaction price',
      unit: 'dollars',
      axis: 'billed',
      plainLanguage: 'Whole USD average of qualifying hearing-aid invoices.',
      inputs: ['rule.active-line'],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'invoice',
      effectiveDate: '2026-10-21',
      reviewStatus: 'provisional-pending-sme',
      surfaces: ['vcp'],
      kpi: {
        domain: 'revenue',
        kpiClass: 'lagging',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'ratio',
        poolingNotes: '',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
    {
      id: 'vcp.utilization',
      kind: 'kpi',
      version: 1,
      label: 'Utilization',
      unit: 'percent',
      axis: 'none',
      plainLanguage: 'Booked hours divided by open provider hours.',
      inputs: ['datapoint.tested-new'],
      fields: [],
      bucketDate: 'scheduled_at',
      completionClock: 'central',
      grain: 'provider',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp'],
      kpi: {
        domain: 'capacity',
        kpiClass: 'leading',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'ratio',
        poolingNotes: '',
        historySource: 'monthly-snapshot',
        alignmentNotice: null,
      },
    },
    {
      id: 'datapoint.tested-new',
      kind: 'datapoint',
      version: 1,
      label: 'Tested new patients',
      unit: 'count',
      axis: 'none',
      plainLanguage: 'Count of new patients who completed a testing visit.',
      inputs: ['rule.provisional-test-visit'],
      fields: ['cdr_visit.status'],
      bucketDate: 'scheduled_at',
      completionClock: 'central',
      grain: 'patient',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp'],
    },
    {
      id: 'rule.active-line',
      kind: 'rule',
      version: 1,
      label: 'Active invoice line',
      unit: 'none',
      axis: 'none',
      plainLanguage: 'A line counts when it is not deactivated.',
      inputs: [],
      fields: ['cdr_invoice_line.is_deactivated'],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'line',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp', 'financial'],
    },
    {
      id: 'rule.provisional-test-visit',
      kind: 'rule',
      version: 1,
      label: 'Provisional test visit',
      unit: 'none',
      axis: 'none',
      plainLanguage: 'Counts completed testing visits pending SME sign-off.',
      inputs: [],
      fields: [],
      bucketDate: 'scheduled_at',
      completionClock: 'central',
      grain: 'visit',
      effectiveDate: '2026-10-21',
      reviewStatus: 'provisional-pending-sme',
      surfaces: ['vcp'],
    },
    {
      id: 'financial.invoiced',
      kind: 'kpi',
      version: 1,
      label: 'Invoiced',
      unit: 'cents',
      axis: 'none',
      plainLanguage: 'Dollars billed this month, using the invoice service date.',
      inputs: ['rule.active-line'],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'invoice',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['financial'],
      kpi: {
        domain: 'revenue',
        kpiClass: 'lagging',
        direction: 'higherIsBetter',
        lowerIsBetter: false,
        poolingKind: 'sum',
        poolingNotes: '',
        historySource: 'live-as-of',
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
        { rank: 1, label: 'Available new', ids: ['vcp.avail-new'], note: 'New tested patients.' },
        {
          rank: 2,
          label: 'Help rate',
          ids: ['vcp.close-rate'],
          note: 'Maps to Close rate in the catalog.',
        },
        { rank: 3, label: 'Repurchase', ids: ['vcp.repurchase-rate'], note: 'Existing patients.' },
        { rank: 4, label: 'ATP', ids: ['vcp.atp'], note: 'Hearing-aid invoice average.' },
        { rank: 5, label: 'Capacity', ids: ['vcp.utilization'], note: 'Provider schedule share.' },
      ],
    },
    {
      id: 'care-4-5',
      label: 'Care 4-5',
      side: 'clinical',
      items: [
        { rank: 1, label: 'Patient satisfaction', ids: [], note: 'Not yet modeled.' },
        { rank: 2, label: 'Bullseye heat map', ids: [], note: 'Not yet modeled.' },
        {
          rank: 3,
          label: '% of database in lifetime tracking',
          ids: [],
          note: 'Not yet modeled.',
        },
        { rank: 4, label: 'Wear time tracking', ids: [], note: 'Not yet modeled.' },
        { rank: 5, label: 'Socialization change', ids: [], note: 'Not yet modeled.' },
      ],
    },
  ],
}

function grantedAccess(): FeatureAccessResponse {
  return {
    features: ['vcp.calculator'],
    decisions: {
      'vcp.calculator': { granted: true, visible: true },
    } as FeatureAccessResponse['decisions'],
  }
}

function renderRoute(path = '/definitions') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      {/* Default router navigations are startTransition updates on a message
          channel. findByText's timer can fire first when the runner is busy,
          so effect-driven reveals never become visible. Commit in the same turn. */}
      <MemoryRouter initialEntries={[path]} unstable_useTransitions={false}>
        <Routes>
          <Route element={<RequireAnyFeatureLayout features={DEFINITIONS_FEATURE_KEYS} />}>
            <Route
              path="/definitions"
              element={
                <Profiler
                  id="definitions"
                  onRender={() => {
                    commits += 1
                  }}
                >
                  <DefinitionsRoute />
                </Profiler>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('definitions map screen', () => {
  beforeEach(() => {
    commits = 0
    list.mockReset()
    featureAccess.mockReturnValue({ data: grantedAccess(), isLoading: false, isError: false })
  })

  it('defaults to Performance 4-5 with three columns, exact SVG edges, 4-5 badges, and docked aside', async () => {
    list.mockResolvedValue(catalog)
    const { container } = renderRoute()

    expect(await screen.findByRole('heading', { name: 'Metric definitions' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(
      screen.getByText(
        'How rules, datapoints and KPIs depend on each other. Click any item to trace it.',
      ),
    ).toBeInTheDocument()

    const grid = container.querySelector('[data-slot="definitions-map-grid"]')
    expect(grid).not.toBeNull()
    const sections = within(grid as HTMLElement).getAllByRole('region')
    expect(sections.map((s) => s.getAttribute('aria-label'))).toEqual([
      'KPIs',
      'Datapoints',
      'Rules',
    ])
    expect(screen.getByText('Formulas over datapoints and other KPIs')).toBeInTheDocument()
    expect(screen.getByText('Facts qualified by rules')).toBeInTheDocument()
    expect(screen.getByText('What counts, when and for whom')).toBeInTheDocument()

    // Legend order matches columns (KPI, Datapoint, Rule) then provisional and trace states
    const legend = screen.getByRole('region', { name: 'Map legend' })
    const legendText = legend.textContent ?? ''
    const legendOrder = [
      'KPI',
      'Datapoint',
      'Rule',
      'Provisional (pending SME)',
      'Depends on (upstream)',
      'Feeds (downstream)',
      'Breaks if missing',
    ]
    for (let i = 1; i < legendOrder.length; i += 1) {
      expect(legendText.indexOf(legendOrder[i - 1] as string)).toBeLessThan(
        legendText.indexOf(legendOrder[i] as string),
      )
    }

    // Performance 4-5 closure: exact visible id set equals all 5 KPIs + transitive upstream
    expect(screen.getByText('Showing 8 of 9 definitions.')).toBeInTheDocument()
    const renderedNodeIds = new Set(
      Array.from(container.querySelectorAll('[data-node-id]')).map((el) =>
        el.getAttribute('data-node-id'),
      ),
    )
    expect(renderedNodeIds).toEqual(
      new Set([
        'vcp.avail-new',
        'vcp.close-rate',
        'vcp.repurchase-rate',
        'vcp.atp',
        'vcp.utilization',
        'datapoint.tested-new',
        'rule.active-line',
        'rule.provisional-test-visit',
      ]),
    )
    expect(document.getElementById('financial.invoiced')).toBeNull()

    // Focus strip displays "Help rate" linking to vcp.close-rate, while node keeps "Close rate"
    const strip = screen.getByRole('region', { name: 'Performance 4-5 items' })
    expect(strip).toHaveClass('max-[1100px]:grid-cols-2')
    expect(within(strip).getByText('Help rate')).toBeInTheDocument()
    expect(within(strip).getByRole('button', { name: 'Close rate' })).toHaveAttribute(
      'title',
      'vcp.close-rate',
    )
    expect(within(strip).getByText('SME approved')).toBeInTheDocument()
    expect(within(strip).getAllByText('As built').length).toBeGreaterThanOrEqual(2)
    expect(within(strip).getAllByText('Provisional').length).toBeGreaterThanOrEqual(2)

    // Focus member node carries ring-forest outline and 4-5 badge with membership title
    const closeNode = document.getElementById('vcp.close-rate') as HTMLElement
    expect(closeNode).toHaveAttribute('data-focus-member', 'true')
    expect(closeNode.className).toContain('ring-forest')
    expect(within(closeNode).getByText('4-5')).toHaveAttribute(
      'title',
      'Performance 4-5 #2 Help rate',
    )

    // Rendered SVG edge count equals exact visible inputs edge count (7 edges inside closure)
    const edges = container.querySelectorAll('svg path[data-edge-from]')
    expect(edges).toHaveLength(7)

    // Always-docked detail panel uses responsive 1100px width class (no Sheet swap)
    const aside = screen.getByRole('complementary', { name: 'Definition details' })
    expect(aside).toHaveClass('w-[380px]', 'max-[1100px]:w-[320px]')
    expect(within(aside).getByText('Select a definition')).toBeInTheDocument()
  })

  it('switches to All definitions when removing default filter chip and renders Care 4-5 empty state', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('Showing 8 of 9 definitions.')

    await user.click(screen.getByRole('button', { name: 'Remove default filter' }))
    expect(screen.getByText('Showing 9 of 9 definitions.')).toBeInTheDocument()
    expect(document.getElementById('financial.invoiced')).not.toBeNull()

    await user.click(screen.getByRole('radio', { name: 'Care 4-5' }))
    expect(screen.getByText('Care 4-5 has no definitions yet')).toBeInTheDocument()
    const careStrip = screen.getByRole('region', { name: 'Care 4-5 items' })
    expect(within(careStrip).getByText('Patient satisfaction')).toBeInTheDocument()
    expect(within(careStrip).getAllByText('Not yet defined')).toHaveLength(5)
    expect(document.getElementById('vcp.atp')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Switch to Performance 4-5' }))
    expect(screen.getByText('Showing 8 of 9 definitions.')).toBeInTheDocument()
  })

  it('derives focus badges from API reviewStatus including mixed-status tie-break and falls back when focusSets is empty', async () => {
    const customResponse: DefinitionsListResponse = {
      ...catalog,
      focusSets: [
        {
          id: 'performance-4-5',
          label: 'Custom Focus Label',
          side: 'business',
          items: [
            {
              rank: 1,
              label: 'Mixed cluster item',
              ids: ['vcp.avail-new', 'vcp.close-rate'],
              note: 'SME approved + provisional resolves to Provisional.',
            },
            {
              rank: 2,
              label: 'Unmapped custom item',
              ids: [],
              note: 'Empty ids.',
            },
          ],
        },
      ],
    }
    list.mockResolvedValue(customResponse)
    const first = renderRoute()
    const strip = await screen.findByRole('region', { name: 'Custom Focus Label items' })
    expect(within(strip).getByText('Mixed cluster item')).toBeInTheDocument()
    expect(within(strip).getByText('Provisional')).toBeInTheDocument()
    expect(within(strip).getByText('Not yet defined')).toBeInTheDocument()
    first.unmount()

    // Missing performance-4-5 falls back to All definitions without crashing
    list.mockResolvedValue({ ...catalog, focusSets: [] })
    const fallback = renderRoute()
    expect(await screen.findByText('Showing 9 of 9 definitions.')).toBeInTheDocument()
    expect(document.getElementById('financial.invoiced')).not.toBeNull()
    fallback.unmount()

    // Present performance-4-5 with all empty items shows empty state rather than widening
    list.mockResolvedValue({
      ...catalog,
      focusSets: [
        {
          id: 'performance-4-5',
          label: 'Performance 4-5',
          side: 'business',
          items: [{ rank: 1, label: 'Placeholder', ids: [], note: '' }],
        },
      ],
    })
    renderRoute()
    expect(await screen.findByText('Performance 4-5 has no definitions yet')).toBeInTheDocument()
    expect(document.getElementById('financial.invoiced')).toBeNull()
  })

  it('selects nodes, highlights upstream/downstream, previews what breaks, shows provisional warning, and clears on Escape', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    const { container } = renderRoute()
    await screen.findByText('Showing 8 of 9 definitions.')

    // Select rule.active-line (feeds vcp.close-rate, vcp.repurchase-rate, vcp.atp, and hidden financial.invoiced)
    await user.click(screen.getByRole('button', { name: 'Rule: Active invoice line' }))
    const ruleNode = document.getElementById('rule.active-line') as HTMLElement
    expect(ruleNode).toHaveAttribute('aria-pressed', 'true')
    expect(ruleNode).toHaveAttribute('data-node-state', 'selected')
    expect(document.getElementById('vcp.atp')).toHaveAttribute('data-node-state', 'downstream')
    expect(document.getElementById('vcp.utilization')).toHaveAttribute('data-node-state', 'dimmed')

    const aside = screen.getByRole('complementary', { name: 'Definition details' })
    expect(within(aside).getByText('4')).toBeInTheDocument()
    expect(within(aside).getByText(/KPIs downstream/i)).toBeInTheDocument()
    expect(within(aside).getByText('—')).toBeInTheDocument()
    expect(within(aside).getAllByText('Not in the model yet')).toHaveLength(2)

    // Toggle What breaks if this is missing
    const whatBreaksSwitch = within(aside).getByRole('switch', {
      name: 'What breaks if this is missing',
    })
    await user.click(whatBreaksSwitch)
    expect(document.getElementById('vcp.atp')).toHaveAttribute('data-node-state', 'broken')
    const brokenLabel = within(document.getElementById('vcp.atp') as HTMLElement).getByText(
      'Average transaction price',
    )
    expect(brokenLabel).toHaveClass('line-through')
    expect(
      container.querySelector(
        'svg path[data-edge-from="rule.active-line"][data-edge-to="vcp.atp"]',
      ),
    ).toHaveAttribute('data-edge-state', 'broken')
    expect(within(aside).getByText(/4 KPIs would break/i)).toBeInTheDocument()
    expect(within(aside).getByText(/3 shown in the current filter/i)).toBeInTheDocument()
    expect(within(aside).getAllByText('hidden by filter').length).toBeGreaterThanOrEqual(1)

    // Selecting a KPI with a provisional upstream dependency resets whatBreaks and shows warning
    await user.click(screen.getByRole('button', { name: 'KPI: Available new' }))
    expect(
      within(aside).queryByRole('switch', { name: 'What breaks if this is missing' }),
    ).toBeNull()
    expect(
      within(aside).getByText(/Built on 1 provisional definition pending SME review/i),
    ).toBeInTheDocument()
    expect(document.getElementById('rule.provisional-test-visit')).toHaveAttribute(
      'data-node-state',
      'upstream',
    )

    // Escape clears selection
    await user.keyboard('{Escape}')
    expect(within(aside).getByText('Select a definition')).toBeInTheDocument()
    expect(document.getElementById('vcp.avail-new')).toHaveAttribute('aria-pressed', 'false')
  })

  it('renders unselected catalog summary and selected focus-membership badges, counted link headings, kind badges, and None on empty lists (AC6)', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('Showing 8 of 9 definitions.')

    const aside = screen.getByRole('complementary', { name: 'Definition details' })

    // Unselected guidance and catalog summary <dl>
    expect(within(aside).getByRole('heading', { name: 'Select a definition' })).toBeInTheDocument()
    expect(
      within(aside).getByText(/what it depends on \(blue\), what it feeds \(amber\)/i),
    ).toBeInTheDocument()
    expect(within(aside).getByText(/The default filter/i)).toBeInTheDocument()
    expect(within(aside).getByRole('heading', { name: 'Catalog' })).toBeInTheDocument()

    const readDlPairs = (containerEl: HTMLElement): Record<string, string> => {
      const pairs: Record<string, string> = {}
      const dts = Array.from(containerEl.querySelectorAll('dl dt'))
      for (const dt of dts) {
        const dd = dt.nextElementSibling
        if (dd?.tagName === 'DD') {
          pairs[dt.textContent?.trim() ?? ''] = dd.textContent?.trim() ?? ''
        }
      }
      return pairs
    }

    expect(readDlPairs(aside)).toEqual({
      Definitions: '9',
      KPIs: '6',
      Datapoints: '1',
      Rules: '2',
      Provisional: '3',
      Version: '4',
    })

    const linkSectionByHeading = (headingText: string): HTMLElement => {
      const heading = within(aside).getByRole('heading', { name: headingText })
      return heading.parentElement as HTMLElement
    }

    // Select a Performance 4-5 KPI with mixed-kind inputs and no downstream dependents
    await user.click(screen.getByRole('button', { name: 'KPI: Close rate, provisional' }))
    expect(
      within(aside).getByText('Performance 4-5 #2 Help rate · Provisional'),
    ).toBeInTheDocument()

    const builtFrom = linkSectionByHeading('Built from (2)')
    const builtFromItems = within(builtFrom).getAllByRole('listitem')
    expect(builtFromItems).toHaveLength(2)
    expect(
      within(builtFromItems[0] as HTMLElement).getByRole('button', { name: 'Tested new patients' }),
    ).toBeInTheDocument()
    expect(within(builtFromItems[0] as HTMLElement).getByText('Datapoint')).toBeInTheDocument()
    expect(
      within(builtFromItems[1] as HTMLElement).getByRole('button', { name: 'Active invoice line' }),
    ).toBeInTheDocument()
    expect(within(builtFromItems[1] as HTMLElement).getByText('Rule')).toBeInTheDocument()

    expect(within(linkSectionByHeading('Feeds directly (0)')).getByText('None')).toBeInTheDocument()

    const allUpstream = linkSectionByHeading('All upstream (3)')
    const upstreamItems = within(allUpstream).getAllByRole('listitem')
    expect(upstreamItems.map((li) => within(li).getByRole('button').textContent)).toEqual([
      'Active invoice line',
      'Provisional test visit',
      'Tested new patients',
    ])
    expect(within(upstreamItems[0] as HTMLElement).getByText('Rule')).toBeInTheDocument()
    expect(within(upstreamItems[1] as HTMLElement).getByText('Rule')).toBeInTheDocument()
    expect(within(upstreamItems[2] as HTMLElement).getByText('Datapoint')).toBeInTheDocument()

    expect(
      within(linkSectionByHeading('All downstream KPIs (0)')).getByText('None'),
    ).toBeInTheDocument()

    // Navigate via a Built from link to a root rule: verify empty upstream lists show 'None' and downstream lists show KPI kind badges
    await user.click(within(builtFrom).getByRole('button', { name: 'Active invoice line' }))
    expect(within(aside).getByRole('heading', { name: 'Active invoice line' })).toBeInTheDocument()
    expect(within(aside).queryByText(/Performance 4-5 #/)).toBeNull()
    expect(within(linkSectionByHeading('Built from (0)')).getByText('None')).toBeInTheDocument()
    expect(within(linkSectionByHeading('All upstream (0)')).getByText('None')).toBeInTheDocument()

    const feedsDirectly = linkSectionByHeading('Feeds directly (4)')
    const directFeedItems = within(feedsDirectly).getAllByRole('listitem')
    expect(directFeedItems).toHaveLength(4)
    for (const item of directFeedItems) {
      expect(within(item).getByText('KPI')).toBeInTheDocument()
    }

    const allDownstreamKpis = linkSectionByHeading('All downstream KPIs (4)')
    const downstreamKpiItems = within(allDownstreamKpis).getAllByRole('listitem')
    expect(downstreamKpiItems).toHaveLength(4)
    for (const item of downstreamKpiItems) {
      expect(within(item).getByText('KPI')).toBeInTheDocument()
    }
  })

  it('marks exact downstream KPI set as broken, renders one bullet per downstream KPI, and selects a hidden KPI when clicking its what-breaks bullet (AC7)', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    const { container } = renderRoute()
    await screen.findByText('Showing 8 of 9 definitions.')

    const aside = screen.getByRole('complementary', { name: 'Definition details' })

    // First verify transitive rule -> datapoint -> 3 KPIs: intermediate datapoint stays downstream (not broken)
    await user.click(
      screen.getByRole('button', { name: 'Rule: Provisional test visit, provisional' }),
    )
    expect(
      within(aside).getByText('Marks every downstream KPI as unavailable. Read-only.'),
    ).toBeInTheDocument()
    await user.click(within(aside).getByRole('switch', { name: 'What breaks if this is missing' }))

    const transitiveBrokenIds = new Set(
      Array.from(container.querySelectorAll('[data-node-state="broken"]')).map((el) =>
        el.getAttribute('data-node-id'),
      ),
    )
    expect(transitiveBrokenIds).toEqual(
      new Set(['vcp.avail-new', 'vcp.close-rate', 'vcp.utilization']),
    )
    expect(document.getElementById('datapoint.tested-new')).toHaveAttribute(
      'data-node-state',
      'downstream',
    )

    // Now select rule.active-line (3 visible downstream KPIs + 1 hidden financial.invoiced KPI)
    await user.click(screen.getByRole('button', { name: 'Rule: Active invoice line' }))
    const whatBreaksSwitch = within(aside).getByRole('switch', {
      name: 'What breaks if this is missing',
    })
    // Switch remains checked from previous selection or re-toggled — ensure ON
    if (whatBreaksSwitch.getAttribute('aria-checked') !== 'true') {
      await user.click(whatBreaksSwitch)
    }

    // Exact broken node set on the map canvas: only the 3 visible downstream KPIs, and no others
    const brokenNodeIds = new Set(
      Array.from(container.querySelectorAll('[data-node-state="broken"]')).map((el) => {
        const id = el.getAttribute('data-node-id')
        if (id == null) throw new Error('Expected broken node to have data-node-id')
        return id
      }),
    )
    expect(brokenNodeIds).toEqual(new Set(['vcp.atp', 'vcp.close-rate', 'vcp.repurchase-rate']))
    for (const id of brokenNodeIds) {
      const node = document.getElementById(id) as HTMLElement
      expect(node.querySelector('.line-through')).not.toBeNull()
    }
    expect(
      (document.getElementById('vcp.avail-new') as HTMLElement).querySelector('.line-through'),
    ).toBeNull()
    expect(
      (document.getElementById('vcp.utilization') as HTMLElement).querySelector('.line-through'),
    ).toBeNull()

    // Exact broken SVG edge set
    const brokenEdgeTargets = new Set(
      Array.from(container.querySelectorAll('svg path[data-edge-state="broken"]')).map((el) =>
        el.getAttribute('data-edge-to'),
      ),
    )
    expect(brokenEdgeTargets).toEqual(new Set(['vcp.atp', 'vcp.close-rate', 'vcp.repurchase-rate']))

    // Destructive What-breaks Callout renders summary line and one bullet per downstream KPI (visible first, then hidden)
    const summaryText = within(aside).getByText(/4 KPIs would break/i)
    const callout = summaryText.closest('[data-slot="callout"]') as HTMLElement
    expect(callout).not.toBeNull()
    expect(callout.textContent).toContain(
      '4 KPIs would break (3 shown in the current filter) if Active invoice line were missing or wrong:',
    )

    const bullets = within(callout).getAllByRole('listitem')
    expect(bullets).toHaveLength(4)
    expect(bullets.map((li) => within(li).getByRole('button').textContent)).toEqual([
      'Average transaction price',
      'Close rate',
      'Repurchase rate',
      'Invoiced',
    ])
    expect(within(bullets[0] as HTMLElement).queryByText('hidden by filter')).toBeNull()
    expect(within(bullets[1] as HTMLElement).queryByText('hidden by filter')).toBeNull()
    expect(within(bullets[2] as HTMLElement).queryByText('hidden by filter')).toBeNull()
    expect(within(bullets[3] as HTMLElement).getByText('hidden by filter')).toBeInTheDocument()

    // Clicking the hidden KPI bullet inside the What-breaks Callout widens to All definitions and selects it
    expect(document.getElementById('financial.invoiced')).toBeNull()
    await user.click(within(bullets[3] as HTMLElement).getByRole('button', { name: 'Invoiced' }))

    expect(screen.getByText('Showing 9 of 9 definitions.')).toBeInTheDocument()
    const invoicedNode = document.getElementById('financial.invoiced') as HTMLElement
    expect(invoicedNode).not.toBeNull()
    expect(invoicedNode).toHaveAttribute('aria-pressed', 'true')
    expect(invoicedNode).toHaveAttribute('data-node-state', 'selected')
    expect(within(aside).getByRole('heading', { name: 'Invoiced' })).toBeInTheDocument()
    expect(
      within(aside).queryByRole('switch', { name: 'What breaks if this is missing' }),
    ).toBeNull()
  })

  it('loads the catalog once and filters client-side with non-hiding search and Clear filters', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByText('Showing 8 of 9 definitions.')
    expect(list).toHaveBeenCalledTimes(1)

    async function expectQuiet() {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 40))
      })
      expect(commits).toBeLessThan(40)
      expect(list).toHaveBeenCalledTimes(1)
      commits = 0
    }

    // Search highlights visible nodes without hiding non-matches and counts whole-catalog matches
    const search = screen.getByRole('searchbox', { name: 'Search' })
    await user.type(search, 'invoiced')
    await expectQuiet()
    expect(screen.getByText('Showing 8 of 9 definitions.')).toBeInTheDocument()
    expect(screen.getByText('Search: "invoiced" (1 match)')).toBeInTheDocument()
    expect(document.getElementById('vcp.atp')).not.toBeNull()

    await user.clear(search)
    await user.type(search, 'deactivated')
    await expectQuiet()
    expect(document.getElementById('rule.active-line')).toHaveAttribute('data-search-match', 'true')
    expect(document.getElementById('vcp.atp')).not.toHaveAttribute('data-search-match')
    expect(screen.getByText('Showing 8 of 9 definitions.')).toBeInTheDocument()

    // Kind filter hides non-matching columns and shows placeholder
    await user.click(screen.getByRole('combobox', { name: 'Kind' }))
    await user.click(screen.getByRole('option', { name: 'Rule' }))
    await expectQuiet()
    expect(screen.getByText('Showing 2 of 9 definitions.')).toBeInTheDocument()
    expect(screen.getAllByText('None in this filter')).toHaveLength(2)

    // Impossible intersection triggers empty filter state
    await user.click(screen.getByRole('combobox', { name: 'Review' }))
    await user.click(screen.getByRole('option', { name: 'SME approved' }))
    await expectQuiet()
    expect(screen.getByText('No definitions match')).toBeInTheDocument()

    // Clear filters sets focus to All definitions and clears search and facets
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement)
    await expectQuiet()
    expect(screen.getByText('Showing 9 of 9 definitions.')).toBeInTheDocument()
    expect(search).toHaveValue('')
    expect(document.getElementById('financial.invoiced')).not.toBeNull()
  })

  it('reveals hidden deep-linked or clicked nodes by switching to All definitions and clearing facets (Decision 6)', async () => {
    const scrollIntoView = vi
      .spyOn(Element.prototype, 'scrollIntoView')
      .mockImplementation(() => undefined)
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()

    // Direct deep link to a node hidden by both default focus and URL facet filters
    const first = renderRoute('/definitions?kind=rule&surface=financial#vcp.atp')
    expect(await screen.findByText('Showing 9 of 9 definitions.')).toBeInTheDocument()
    expect(document.getElementById('vcp.atp')).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => {
      expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('vcp.atp'))
    })
    first.unmount()

    // Clicking a hidden target from the detail panel while under Performance 4-5 + facet
    scrollIntoView.mockClear()
    renderRoute('/definitions?kind=rule')
    await screen.findByText('Showing 2 of 9 definitions.')
    await user.click(screen.getByRole('button', { name: 'Rule: Active invoice line' }))
    const aside = screen.getByRole('complementary', { name: 'Definition details' })
    const invoicedBtn = within(aside).getAllByRole('button', { name: 'Invoiced' })[0] as HTMLElement
    await user.click(invoicedBtn)
    expect(screen.getByText('Showing 9 of 9 definitions.')).toBeInTheDocument()
    expect(document.getElementById('financial.invoiced')).toHaveAttribute('aria-pressed', 'true')
    scrollIntoView.mockRestore()
  })

  it('handles keyboard selection, labelled focus group, URL param hydration, and malformed hashes', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()

    const malformed = renderRoute('/definitions#%')
    expect(await screen.findByRole('heading', { name: 'Metric definitions' })).toBeInTheDocument()
    malformed.unmount()

    const hydrated = renderRoute('/definitions?focus=all&kind=kpi&review=provisional-pending-sme')
    expect(await screen.findByText('Showing 2 of 9 definitions.')).toBeInTheDocument()
    expect(document.getElementById('vcp.close-rate')).not.toBeNull()
    expect(document.getElementById('vcp.atp')).not.toBeNull()
    expect(document.getElementById('financial.invoiced')).toBeNull()
    hydrated.unmount()

    renderRoute('/definitions#does.not.exist')
    expect(await screen.findByText('Showing 8 of 9 definitions.')).toBeInTheDocument()
    expect(screen.getByRole('group', { name: /default filter/i })).toBeInTheDocument()

    const atpNode = screen.getByRole('button', {
      name: 'KPI: Average transaction price, provisional',
    })
    atpNode.focus()
    await user.keyboard('{Enter}')
    expect(atpNode).toHaveAttribute('aria-pressed', 'true')
    // vcp.atp only depends on as-built rule.active-line → no provisional-upstream warning callout
    expect(screen.queryByText(/provisional definition.*pending SME review/i)).toBeNull()

    await user.keyboard('{Escape}')
    expect(atpNode).toHaveAttribute('aria-pressed', 'false')

    const repNode = screen.getByRole('button', { name: 'KPI: Repurchase rate' })
    repNode.focus()
    await user.keyboard(' ')
    expect(repNode).toHaveAttribute('aria-pressed', 'true')
  })

  it('downloads the full catalog CSV when clicking Download spreadsheet', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    let downloadedBlob: Blob | null = null
    const createObjectURL = vi.fn((blob: Blob) => {
      downloadedBlob = blob
      return 'blob:definitions-csv'
    })
    const revokeObjectURL = vi.fn()
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined)
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL })

    renderRoute()
    await screen.findByText('Showing 8 of 9 definitions.')
    await user.click(screen.getByRole('button', { name: 'Download spreadsheet' }))

    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)
    expect(downloadedBlob).not.toBeNull()
    const text = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(downloadedBlob as Blob)
    })
    expect(text).toContain('id,kind,label,reviewStatus')
    expect(text).toContain('financial.invoiced')
    expect(text).toContain('vcp.close-rate')

    clickSpy.mockRestore()
    vi.unstubAllGlobals()
  })

  it('shows loading, empty, error, and access-denied states', async () => {
    list.mockReturnValue(new Promise(() => undefined))
    const loading = renderRoute()
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
    loading.unmount()

    list.mockResolvedValue({ definitionVersion: 4, items: [], focusSets: [] })
    const empty = renderRoute()
    expect(await screen.findByText('No definitions')).toBeInTheDocument()
    empty.unmount()

    list.mockRejectedValue(new Error('down'))
    const errored = renderRoute()
    expect(await screen.findByText('Could not load definitions.')).toBeInTheDocument()
    errored.unmount()

    list.mockReset()
    featureAccess.mockReturnValue({
      data: { features: [], decisions: {} },
      isLoading: false,
      isError: false,
    })
    renderRoute()
    expect(screen.getByRole('heading', { name: 'Access denied' })).toBeInTheDocument()
    expect(list).not.toHaveBeenCalled()
  })
})

describe('financial KPI help', () => {
  it.each([
    ['invoiced', 'What Invoiced includes', 'issued_at', 'financial.invoiced'],
    ['delivered', 'What Delivered includes', 'delivered_at', 'financial.delivered'],
    ['collected', 'What Collected includes', 'paid_at', 'financial.collected'],
  ] as const)('shows %s help with foreground emphasis', async (metric, title, marker, id) => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <FinancialKpiHelp metric={metric} />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: title }))
    expect(screen.getByText(new RegExp(marker))).toBeInTheDocument()
    const strong = document.querySelector('dialog strong, [role="dialog"] strong')
    expect(strong?.closest('.text-muted-foreground')).toHaveClass('[&_strong]:text-foreground')
    expect(screen.getByRole('link', { name: 'Full definition' })).toHaveAttribute(
      'href',
      `/definitions#${id}`,
    )
  })
})
