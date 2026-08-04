import { testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import ContactsRoute from '@/routes/operational/contacts'
import ContractsRoute from '@/routes/operational/contracts'
import LicensesRoute from '@/routes/operational/licenses'
import VendorsRoute from '@/routes/operational/vendors'
import PracticeProfileRoute from '@/routes/org-profile/index'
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
  http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function mockPracticeSession() {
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
}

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
  it('renders contracts page empty state', async () => {
    mockPracticeSession()
    renderWithProviders(<ContractsRoute />)

    expect(screen.getByRole('heading', { name: /^Contracts$/i })).toBeInTheDocument()
    expect(screen.getByText(/Organization: practice-org/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/No contracts yet/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Add contract/i })).toBeInTheDocument()
  })

  it('renders licenses page empty state', async () => {
    mockPracticeSession()
    renderWithProviders(<LicensesRoute />)

    expect(screen.getByRole('heading', { name: /^Licenses$/i })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/No licenses yet/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Add license/i })).toBeInTheDocument()
  })

  it('renders contacts page empty state and opens add form', async () => {
    const user = userEvent.setup()
    mockPracticeSession()
    renderWithProviders(<ContactsRoute />)

    expect(screen.getByRole('heading', { name: /^Contacts$/i })).toBeInTheDocument()
    expect(screen.getByText(/Organization: practice-org/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/No contacts yet/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Add contact/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Add contact/i }))
    expect(await screen.findByRole('heading', { name: /Add contact/i })).toBeInTheDocument()
  })

  it('renders vendors page empty state and opens add form', async () => {
    const user = userEvent.setup()
    mockPracticeSession()
    renderWithProviders(<VendorsRoute />)

    expect(screen.getByRole('heading', { name: /^Vendors$/i })).toBeInTheDocument()
    expect(screen.getByText(/Organization: practice-org/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/No vendors yet/i)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /Add vendor/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Add vendor/i }))
    expect(await screen.findByRole('heading', { name: /Add vendor/i })).toBeInTheDocument()
  })

  it('renders practice profile page', async () => {
    mockPracticeSession()
    renderWithProviders(<PracticeProfileRoute />)

    expect(screen.getByRole('heading', { name: /^Practice profile$/i })).toBeInTheDocument()
    expect(
      screen.getByText(/Legal names, tax ID, HQ address, and owner contacts for this practice/i),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /save/i })).toBeInTheDocument())
  })

  it('renders audiology equipment page', async () => {
    mockPracticeSession()
    renderWithProviders(<EquipmentManagementView category="audiology" />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Audiology equipment/i })).toBeInTheDocument(),
    )
    expect(screen.getByText(/Organization: practice-org/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add equipment/i })).toBeInTheDocument()
    expect(screen.getByText(/No equipment yet/i)).toBeInTheDocument()
    expect(screen.queryByText(/^Category$/)).not.toBeInTheDocument()
  })

  it('renders business equipment page', async () => {
    mockPracticeSession()
    renderWithProviders(<EquipmentManagementView category="business" />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Business equipment/i })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Add equipment/i })).toBeInTheDocument()
    expect(screen.getByText(/No equipment yet/i)).toBeInTheDocument()
  })
})
