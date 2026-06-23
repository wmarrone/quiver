import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import VcpCalculatorRoute from '@/routes/vcp/index'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: {
        id: 1,
        slug: 'user-1',
        email: 'a@b.com',
        firstName: 'A',
        lastName: 'B',
        orgId: 10,
        orgSlug: 'practice',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 2,
        homeIsAdmin: true,
      },
      impersonation: null,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: [] }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: {
      features: ['acquisitions.summary', 'vcp.calculator'],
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
            <Route element={<ShellSelector />}>
              <Route path="/vcp" element={<VcpCalculatorRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('vcp routes smoke', () => {
  it('renders VCP Calculator at /vcp', () => {
    renderAppAt('/vcp')
    expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    expect(screen.getByText('ANNUAL REVENUE')).toBeInTheDocument()
    expect(screen.getByText('REVENUE / HOUR')).toBeInTheDocument()
    expect(screen.getByText('AV NEW')).toBeInTheDocument()
    expect(screen.getByText('REPURCHASE')).toBeInTheDocument()
    expect(screen.queryByText('ACTUAL')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('ANNUAL REVENUE')).not.toHaveAttribute('type', 'number')
    expect(screen.getAllByLabelText(/goal/i).length).toBeGreaterThanOrEqual(1)
  })
})
