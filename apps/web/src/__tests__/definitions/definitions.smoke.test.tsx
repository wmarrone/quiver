import { FinancialKpiHelp } from '@/components/financial/FinancialKpiHelp'
import { RequireAnyFeatureLayout } from '@/routes/RequireAnyFeatureLayout'
import DefinitionsRoute from '@/routes/definitions'
import type { DefinitionsListResponse, FeatureAccessResponse } from '@quiver/types'
import { DEFINITIONS_FEATURE_KEYS } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const list = vi.fn()
const featureAccess = vi.fn()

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
            <Route path="/definitions" element={<DefinitionsRoute />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('definitions screen', () => {
  beforeEach(() => {
    list.mockReset()
    featureAccess.mockReturnValue({ data: grantedAccess(), isLoading: false, isError: false })
  })

  it('renders groups, a provisional badge, and an input link', async () => {
    list.mockResolvedValue(catalog)
    renderRoute()
    expect(await screen.findByRole('heading', { name: 'KPIs (2)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rules (1)' })).toBeInTheDocument()
    expect(screen.getByText('Provisional')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Active invoice line' })).toHaveAttribute(
      'href',
      '/definitions#rule.active-line',
    )
    expect(screen.getByText(/Channel: billed/)).toBeInTheDocument()
  })

  it('filters by search and by surface', async () => {
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByRole('heading', { name: 'KPIs (2)' })
    await user.type(screen.getByRole('textbox', { name: 'Search definitions' }), 'deactivated')
    expect(screen.getByRole('heading', { name: 'Rules (1)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /KPIs/ })).not.toBeInTheDocument()
    await user.clear(screen.getByRole('textbox', { name: 'Search definitions' }))
    await user.click(screen.getByRole('button', { name: 'Financial' }))
    expect(screen.getByRole('heading', { name: 'KPIs (1)' })).toBeInTheDocument()
    expect(screen.getByText('Invoiced')).toBeInTheDocument()
    expect(screen.queryByText('Average transaction price')).not.toBeInTheDocument()
  })

  it('resets filters and scrolls when an input target was hidden', async () => {
    const scrollIntoView = vi
      .spyOn(Element.prototype, 'scrollIntoView')
      .mockImplementation(() => undefined)
    list.mockResolvedValue(catalog)
    const user = userEvent.setup()
    renderRoute()
    await screen.findByRole('heading', { name: 'KPIs (2)' })
    await user.type(screen.getByRole('textbox', { name: 'Search definitions' }), 'transaction')
    expect(screen.queryByRole('heading', { name: /Rules/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Active invoice line' }))
    expect(await screen.findByRole('heading', { name: 'Rules (1)' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search definitions' })).toHaveValue('')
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
    expect(await screen.findByText('No definitions match')).toBeInTheDocument()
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
  it('links Invoiced to its definition', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <FinancialKpiHelp metric="invoiced" />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: 'What Invoiced includes' }))
    expect(screen.getByRole('link', { name: 'Full definition' })).toHaveAttribute(
      'href',
      '/definitions#financial.invoiced',
    )
  })
})
