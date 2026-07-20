import { testApiBase } from '@/__tests__/test-utils'
import { FacilitiesManagementView } from '@/components/operational/FacilitiesManagementView'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockSessionQuery(),
}))

const emptyProfile = {
  id: null,
  slug: null,
  orgId: 10,
  legalNames: [],
  dbaNames: [],
  taxId: null,
  entityStructure: null,
  yearFounded: null,
  hqAddressLine1: null,
  hqAddressLine2: null,
  hqCity: null,
  hqState: null,
  hqPostalCode: null,
  hqCountry: 'US',
  acquisitionDate: null,
  notes: null,
  ownerContactSlug: null,
  primaryContactSlug: null,
  deactivatedAt: null,
  createdAt: null,
  updatedAt: null,
}

const server = setupServer(
  http.get(`${testApiBase}/api/org-profile`, () => HttpResponse.json(emptyProfile)),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderWithProviders(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('operational routes smoke', () => {
  it('renders facilities management with org operational profile', async () => {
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
    expect(screen.getByRole('tab', { name: /Profile/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Contracts/i })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Licenses/i })).toBeInTheDocument()
    expect(screen.getByText(/Practice operational profile/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument())
  })

  it('renders facilities contracts tab empty state', async () => {
    const user = userEvent.setup()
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

    await waitFor(() => expect(screen.getByRole('tab', { name: /Contracts/i })).toBeInTheDocument())
    await user.click(screen.getByRole('tab', { name: /Contracts/i }))
    await waitFor(() => expect(screen.getByText(/No contracts yet/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Add contract/i })).toBeInTheDocument()
  })

  it('renders equipment management list', async () => {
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

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Equipment management/i })).toBeInTheDocument(),
    )
    expect(screen.getByText(/Organization: network-org/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add equipment/i })).toBeInTheDocument()
    expect(screen.getByText(/No equipment yet/i)).toBeInTheDocument()
  })
})
