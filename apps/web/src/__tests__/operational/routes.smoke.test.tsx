import { testApiBase } from '@/__tests__/test-utils'
import { FacilitiesManagementView } from '@/components/operational/FacilitiesManagementView'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

const { mockSessionQuery } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockSessionQuery(),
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

describe('operational routes smoke', () => {
  it('renders facilities management placeholder', () => {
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

    renderWithProviders(<FacilitiesManagementView />)

    expect(screen.getByRole('heading', { name: /Facilities management/i })).toBeInTheDocument()
    expect(screen.getByText(/Organization: practice-org/i)).toBeInTheDocument()
    expect(
      screen.getByText(/Track ownership, lease, and maintenance for practice locations/i),
    ).toBeInTheDocument()
  })

  it('renders equipment management placeholder', () => {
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

    renderWithProviders(<EquipmentManagementView />)

    expect(screen.getByRole('heading', { name: /Equipment management/i })).toBeInTheDocument()
    expect(screen.getByText(/Organization: network-org/i)).toBeInTheDocument()
    expect(screen.getByText(/calibration, and certification — coming soon/i)).toBeInTheDocument()
  })
})
