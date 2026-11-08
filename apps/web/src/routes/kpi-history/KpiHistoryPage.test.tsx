import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import KpiHistoryRoute from '@/routes/kpi-history'

const scopes = {
  scopes: [{ kind: 'practice' as const, slug: 'north', label: 'North', inactive: false }],
  defaultScope: { kind: 'practice' as const, slug: 'north' },
}

const history = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    vcp: {
      getKpiHistoryScopes: () => Promise.resolve(scopes),
      getKpiHistory: (...args: unknown[]) => history(...args),
    },
  }),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useAdminOrgContext: () => ({ xOrgContext: 'north' }),
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <KpiHistoryRoute />
    </QueryClientProvider>,
  )
}

describe('KPI history page', () => {
  beforeEach(() => {
    history.mockReset()
    history.mockImplementation((query: { includeBreakdown?: boolean; months?: number }) => {
      if (query.includeBreakdown) {
        return Promise.resolve({
          months: ['2026-01'],
          scope: {
            kind: 'practice',
            slug: 'north',
            label: 'North',
            earliestMonth: '2026-01',
            values: { 'vcp.hours-available': [{ value: 3 }] },
            yoy: {},
          },
          breakdown: [
            {
              kind: 'location',
              slug: 'main',
              label: 'Main',
              earliestMonth: '2026-01',
              values: { 'vcp.hours-available': [{ value: 1 }] },
              yoy: {},
            },
          ],
        })
      }
      return Promise.resolve({
        months: ['2026-01'],
        scope: {
          kind: 'practice',
          slug: 'north',
          label: 'North',
          earliestMonth: '2026-01',
          values: { 'vcp.hours-available': [{ value: 3 }] },
          yoy: {},
        },
      })
    })
  })

  it('renders a practice with no operating units and the By KPI breakdown', async () => {
    renderPage()
    expect(await screen.findByRole('option', { name: 'North' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Downtown' })).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'History view' }), 'byKpi')
    expect(await screen.findByLabelText('KPI history by KPI')).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: 'Main' })).toBeInTheDocument()
    expect(screen.queryByRole('rowheader', { name: 'Downtown' })).not.toBeInTheDocument()
    const breakdownCall = history.mock.calls
      .map((call) => call[0] as { includeBreakdown?: boolean; kpiId?: string })
      .find((query) => query.includeBreakdown === true)
    expect(breakdownCall?.kpiId).toBe('vcp.hours-available')
  })

  it('asks for the months back to earliestMonth instead of 240', async () => {
    renderPage()
    expect(await screen.findByRole('option', { name: 'North' })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'History horizon' }), 'all')
    await screen.findByRole('option', { name: 'North' })
    const months = history.mock.calls.map((call) => (call[0] as { months?: number }).months)
    expect(months).toContain(10)
    expect(months).not.toContain(240)
  })

  it('filters the number table by indicator class, domain, and search', async () => {
    history.mockImplementation(() =>
      Promise.resolve({
        months: ['2026-01'],
        scope: {
          kind: 'practice',
          slug: 'north',
          label: 'North',
          earliestMonth: '2026-01',
          values: {
            'vcp.hours-available': [{ value: 3 }],
            'vcp.revenue-cents': [{ value: 4 }],
          },
          yoy: {},
        },
      }),
    )
    renderPage()
    expect(
      await screen.findByRole('rowheader', { name: /Provider hours available/ }),
    ).toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: /Revenue/ })).toBeInTheDocument()
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Indicator class' }),
      'lagging',
    )
    expect(
      screen.queryByRole('rowheader', { name: /Provider hours available/ }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: /Revenue/ })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Indicator class' }), 'all')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Domain' }), 'revenue')
    expect(
      screen.queryByRole('rowheader', { name: /Provider hours available/ }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('rowheader', { name: /Revenue/ })).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Domain' }), 'all')
    await userEvent.type(screen.getByRole('textbox', { name: 'KPI search' }), 'zzz')
    expect(screen.queryByRole('rowheader', { name: /Revenue/ })).not.toBeInTheDocument()
    expect(screen.getByText('No KPI history for this scope.')).toBeInTheDocument()
  })

  it('retries a failed history load', async () => {
    history.mockRejectedValueOnce(new Error('nope'))
    renderPage()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(history.mock.calls.length).toBeGreaterThan(1)
  })
})
