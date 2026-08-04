import { testApiBase } from '@/__tests__/test-utils'
import { PracticeFinancialDashboard } from '@/components/financial/PracticeFinancialDashboard'
import { PortfolioFinancialDashboard } from '@/components/financial/PortfolioFinancialDashboard'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockSessionQuery(),
}))

vi.mock('@/hooks/useActiveOrgName', () => ({
  useActiveOrgName: () => mockActiveOrgName(),
}))

function renderWithProviders(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('financial dashboard routes smoke', () => {
  it('renders practice manager dashboard placeholder', () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
          id: 1,
          slug: 'user-1',
          email: 'a@b.com',
          firstName: 'A',
          lastName: 'B',
          orgId: 10,
          orgSlug: 'practice-org',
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
    })

    renderWithProviders(<PracticeFinancialDashboard />)

    expect(screen.getByRole('heading', { name: /Financial dashboard/i })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /Manager view/i })).toBeInTheDocument()
    expect(screen.getByText(/Organization: Practice Org/i)).toBeInTheDocument()
  })

  it('renders portfolio dashboard placeholder', () => {
    mockActiveOrgName.mockReturnValue('Network Org')
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
          id: 1,
          slug: 'user-1',
          email: 'a@b.com',
          firstName: 'A',
          lastName: 'B',
          orgId: 10,
          orgSlug: 'network-org',
          orgType: 1,
          isAdmin: true,
          isProvider: false,
          cognitoSub: null,
          canAccessPhi: true,
          homeUserId: 1,
          homeOrgId: 10,
          homeOrgType: 1,
          homeIsAdmin: true,
        },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    renderWithProviders(<PortfolioFinancialDashboard />)

    expect(
      screen.getByRole('heading', { name: /Portfolio financial dashboard/i }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Organization: Network Org/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Portfolio rollup financial dashboard is coming soon/i),
    ).toBeInTheDocument()
  })
})
