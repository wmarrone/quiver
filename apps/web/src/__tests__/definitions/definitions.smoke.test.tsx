import { FinancialKpiHelp } from '@/components/financial/FinancialKpiHelp'
import { RequireAnyFeatureLayout } from '@/routes/RequireAnyFeatureLayout'
import DefinitionsRoute from '@/routes/definitions'
import type { DefinitionsListResponse, FeatureAccessResponse } from '@quiver/types'
import { DEFINITIONS_FEATURE_KEYS } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Profiler } from 'react'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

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
  definitionVersion: 1,
  items: [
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
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'line',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['vcp', 'financial'],
    },
    {
      id: 'financial.invoiced',
      kind: 'kpi',
      version: 1,
      label: 'Invoiced',
      unit: 'cents',
      axis: 'none',
      plainLanguage: 'Dollars billed this month, using the invoice service date.',
      inputs: [],
      fields: [],
      bucketDate: 'issued_at',
      completionClock: 'central',
      grain: 'invoice',
      effectiveDate: '2026-10-21',
      reviewStatus: 'as-built',
      surfaces: ['financial'],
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
      <MemoryRouter initialEntries={[path]}>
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

describe('definitions screen', () => {
  beforeEach(() => {
    commits = 0
    list.mockReset()
    featureAccess.mockReturnValue({ data: grantedAccess(), isLoading: false, isError: false })
  })

  it('renders rows, a provisional badge, and an input link', async () => {
    list.mockResolvedValue(catalog)
    renderRoute()
    expect(await screen.findByRole('table', { name: 'Metric definitions' })).toBeInTheDocument()
    expect(screen.getByText('Average transaction price')).toBeInTheDocument()
    expect(screen.getByText('Invoiced')).toBeInTheDocument()
    expect(screen.getByText('rule.active-line')).toBeInTheDocument()
    expect(screen.getByText('Provisional')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Active invoice line' })).toHaveAttribute(
      'href',
      '/definitions#rule.active-line',
    )
    expect(screen.getByRole('cell', { name: 'billed' })).toBeInTheDocument()
  })

  it('sorts by kind', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    const table = await screen.findByRole('table', { name: 'Metric definitions' })
    await user.click(screen.getByRole('button', { name: 'Sort Kind ascending' }))
    const labels = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getAllByRole('cell')[0]?.textContent ?? '')
    expect(labels()[2]).toContain('Active invoice line')
    await user.click(screen.getByRole('button', { name: 'Sort Kind descending' }))
    expect(labels()[0]).toContain('Active invoice line')
  })

  it('loads the catalog once and keeps sort, search, and filters in the browser', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByRole('table', { name: 'Metric definitions' })
    expect(list).toHaveBeenCalledTimes(1)

    async function expectQuiet() {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50))
      })
      expect(commits).toBeLessThan(40)
      expect(list).toHaveBeenCalledTimes(1)
      commits = 0
    }

    const search = screen.getByRole('textbox', { name: 'Search Metric definitions' })
    await user.type(search, 'rule')
    await expectQuiet()
    expect(screen.getByText('rule.active-line')).toBeInTheDocument()
    expect(screen.queryByText('Average transaction price')).not.toBeInTheDocument()
    await user.clear(search)
    await expectQuiet()

    await user.click(screen.getByRole('combobox', { name: 'Kind' }))
    await user.click(screen.getByRole('option', { name: 'Rule' }))
    await expectQuiet()
    expect(screen.getByText('rule.active-line')).toBeInTheDocument()
    expect(screen.queryByText('Invoiced')).not.toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Kind' }))
    await user.click(screen.getByRole('option', { name: 'All' }))
    await expectQuiet()

    await user.click(screen.getByRole('combobox', { name: 'Surface' }))
    await user.click(screen.getByRole('option', { name: 'Financial' }))
    await expectQuiet()
    expect(screen.getByText('Invoiced')).toBeInTheDocument()
    expect(screen.queryByText('Average transaction price')).not.toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Surface' }))
    await user.click(screen.getByRole('option', { name: 'All' }))
    await expectQuiet()

    await user.click(screen.getByRole('button', { name: 'Sort Kind ascending' }))
    await expectQuiet()
    await user.click(screen.getByRole('button', { name: 'Sort Kind descending' }))
    await expectQuiet()
    expect(screen.getByText('rule.active-line')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Filter Unit' }))
    await user.type(await screen.findByPlaceholderText('Search unit…'), 'cents')
    await expectQuiet()
    expect(screen.getByText('Invoiced')).toBeInTheDocument()
    expect(screen.queryByText('rule.active-line')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filter' }))
    await expectQuiet()

    await user.click(screen.getByRole('combobox', { name: 'Rows per page' }))
    await user.click(screen.getByRole('option', { name: '25' }))
    await expectQuiet()
    expect(screen.getByText('Average transaction price')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Columns' }))
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Unit' }))
    await expectQuiet()
    expect(screen.queryByRole('button', { name: 'Filter Unit' })).not.toBeInTheDocument()
  })

  it('filters by search and by surface', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByRole('table', { name: 'Metric definitions' })
    await user.type(
      screen.getByRole('textbox', { name: 'Search Metric definitions' }),
      'deactivated',
    )
    expect(screen.getByText('Active invoice line')).toBeInTheDocument()
    expect(screen.queryByText('Average transaction price')).not.toBeInTheDocument()
    expect(screen.queryByText('Invoiced')).not.toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', { name: 'Search Metric definitions' }))
    await user.click(screen.getByRole('combobox', { name: 'Surface' }))
    await user.click(screen.getByRole('option', { name: 'Financial' }))
    expect(screen.getByText('Invoiced')).toBeInTheDocument()
    expect(screen.queryByText('Average transaction price')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Filter Unit' }))
    await user.type(await screen.findByPlaceholderText('Search unit…'), 'cents')
    expect(screen.getByText('Invoiced')).toBeInTheDocument()
    expect(screen.queryByText('rule.active-line')).not.toBeInTheDocument()
  })

  it('resets filters and scrolls when an input target was hidden', async () => {
    const scrollIntoView = vi
      .spyOn(Element.prototype, 'scrollIntoView')
      .mockImplementation(() => undefined)
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByRole('table', { name: 'Metric definitions' })
    await user.type(
      screen.getByRole('textbox', { name: 'Search Metric definitions' }),
      'transaction',
    )
    expect(screen.queryByText('rule.active-line')).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Active invoice line' }))
    expect(await screen.findByText('rule.active-line')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search Metric definitions' })).toHaveValue('')
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('rule.active-line'))
    scrollIntoView.mockClear()
    await user.click(screen.getByRole('link', { name: 'Active invoice line' }))
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById('rule.active-line'))
    scrollIntoView.mockRestore()
  })

  it('stays up when the hash cannot be decoded', async () => {
    list.mockResolvedValue(catalog)
    renderRoute('/definitions#%')
    expect(await screen.findByRole('heading', { name: 'Metric definitions' })).toBeInTheDocument()
  })

  it('shows loading, empty, and error states', async () => {
    list.mockReturnValue(new Promise(() => undefined))
    const loading = renderRoute()
    expect(await screen.findByRole('status', { name: 'Loading' })).toBeInTheDocument()
    loading.unmount()

    list.mockResolvedValue({ definitionVersion: 1, items: [] })
    const empty = renderRoute()
    expect(await screen.findByText('No definitions')).toBeInTheDocument()
    empty.unmount()

    list.mockRejectedValue(new Error('down'))
    renderRoute()
    expect(await screen.findByText('Could not load definitions.')).toBeInTheDocument()
  })

  it('denies a session with none of the features and does not load the catalog', () => {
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
