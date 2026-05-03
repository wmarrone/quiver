import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { AppLayout } from '@/routes/AppLayout'
import ValuationParametersRoute from '@/routes/valuation/parameters'
import ValuationPnlSummaryRoute from '@/routes/valuation/pnl-summary'
import ValuationSummaryRoute from '@/routes/valuation/summary'
import { ValuationOutlet } from '@/routes/valuation/ValuationOutlet'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      email: 'a@b.com',
      firstName: 'A',
      lastName: 'B',
      isAdmin: true,
      orgType: 1,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: {
      apps: ['acquisitions', 'org-admin'],
      features: [
        'acquisitions.summary',
        'acquisitions.pnl-summary',
        'acquisitions.parameters',
        'org-admin.users.manage',
        'org-admin.locations.manage',
      ],
    },
    isLoading: false,
    isError: false,
  }),
}))

function renderAppAt(initialEntry: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route element={<AppLayout />}>
              <Route path="/valuation" element={<ValuationOutlet />}>
                <Route index element={<ValuationSummaryRoute />} />
                <Route path="pnl-summary" element={<ValuationPnlSummaryRoute />} />
                <Route path="parameters" element={<ValuationParametersRoute />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('valuation routes smoke', () => {
  it('renders acquisition summary at /valuation', () => {
    renderAppAt('/valuation')
    expect(screen.getByRole('heading', { name: /acquisition summary/i })).toBeInTheDocument()
    expect(
      screen.getAllByRole('columnheader', { name: /Pre-Acquisition/i }).length,
    ).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/^Revenue$/i)).toBeInTheDocument()
  })

  it('renders P&L summary table', () => {
    renderAppAt('/valuation/pnl-summary')
    expect(screen.getByRole('heading', { name: /P&L summary/i })).toBeInTheDocument()
    expect(screen.getByText(/^EBITDA$/i)).toBeInTheDocument()
  })

  it('renders P&L detail page', () => {
    renderAppAt('/valuation/parameters')
    expect(screen.getByRole('heading', { name: /P&L detail/i })).toBeInTheDocument()
    expect(screen.getByText(/^Patients$/i)).toBeInTheDocument()
  })
})
