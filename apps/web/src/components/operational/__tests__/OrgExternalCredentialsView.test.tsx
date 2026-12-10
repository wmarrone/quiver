import { testApiBase } from '@/__tests__/test-utils'
import { OrgExternalCredentialsView } from '@/components/operational/OrgExternalCredentialsView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { ExternalCredentialResponse, VendorContractResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

let rows: ExternalCredentialResponse[] = []
let contracts: VendorContractResponse[] = []
let contractsFetchCount = 0
let lastCredentialTypeQuery: string | null = null

const baseRow: ExternalCredentialResponse = {
  id: 1,
  slug: 'cred123456789012345678',
  orgId: 10,
  hostType: 'location',
  hostSlug: 'loc1234567890123456789',
  hostLabel: 'North Clinic',
  credentialType: 'utility_account',
  credentialTypeUnknown: null,
  linkedContract: null,
  label: 'Power account',
  portalUrl: null,
  username: 'ops@north.test',
  passwordPreview: '••••ab12',
  passwordRotatedAt: '2026-01-01T00:00:00.000Z',
  notes: null,
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  canReveal: true,
  canWrite: true,
}

const server = setupServer(
  http.get(`${testApiBase}/api/external-credentials`, ({ request }) => {
    const url = new URL(request.url)
    lastCredentialTypeQuery = url.searchParams.get('credentialType')
    const filtered =
      lastCredentialTypeQuery != null
        ? rows.filter((r) => r.credentialType === lastCredentialTypeQuery)
        : rows
    return HttpResponse.json(filtered)
  }),
  http.get(`${testApiBase}/api/vendor-contracts`, () => {
    contractsFetchCount += 1
    return HttpResponse.json(contracts)
  }),
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'user1',
        email: 'admin@acme.test',
        firstName: 'Admin',
        lastName: 'User',
        orgId: 10,
        orgSlug: 'acmeorg',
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
    }),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  rows = []
  contracts = []
  contractsFetchCount = 0
  lastCredentialTypeQuery = null
})
afterAll(() => server.close())

function renderView() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <OrgExternalCredentialsView />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('OrgExternalCredentialsView (QVR-201)', () => {
  it('renders "Linked contract (not visible to you)" without leaking slug or hitting contracts API (BH201P-4 / F1)', async () => {
    rows = [
      {
        ...baseRow,
        linkedContract: { visible: false },
      },
    ]
    renderView()
    expect(await screen.findByText('Power account')).toBeInTheDocument()
    expect(screen.getByText('Linked contract (not visible to you)')).toBeInTheDocument()
    expect(contractsFetchCount).toBe(0)
  })

  it('renders hosted vs linked badges, inactive/needs-relink states, and filters by credential type', async () => {
    const contractSlug = 'cslugvisible1234567890'
    contracts = [
      {
        id: 50,
        slug: contractSlug,
        orgId: 10,
        ownerOrgSlug: 'acmeorg',
        ownerName: 'Acme Clinic',
        scope: 'practice',
        locationSlug: null,
        appliesToLocationSlugs: [],
        appliesToPracticeSlugs: [],
        vendorSlug: 'v1',
        vendorName: 'City Electric',
        vendorDeactivated: false,
        contactSlug: null,
        contactName: null,
        contactTitle: null,
        contactDeactivated: false,
        portalUrl: null,
        contractType: 'utilities',
        contractTypeUnknown: null,
        insuranceType: null,
        insuranceTypeUnknown: null,
        description: 'North Utility Plan',
        amountCents: null,
        billingFrequency: null,
        startDate: null,
        endDate: '2027-01-01',
        renewalDate: null,
        autoRenew: false,
        cancellationNoticeDays: null,
        accountNumber: null,
        status: 'active',
        notes: null,
        deactivatedAt: '2026-06-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        documentCount: 0,
        hasPendingDocument: false,
      },
    ]
    rows = [
      {
        ...baseRow,
        id: 1,
        label: 'Power account',
        credentialType: 'utility_account',
        linkedContract: {
          visible: true,
          slug: contractSlug,
          active: false,
          needsRelink: true,
        },
      },
      {
        ...baseRow,
        id: 2,
        slug: 'cred223456789012345678',
        hostType: 'vendor_contract',
        hostSlug: contractSlug,
        hostLabel: 'North Utility Plan',
        label: 'Direct contract login',
        credentialType: 'vendor_portal',
        linkedContract: null,
      },
    ]

    const user = userEvent.setup()
    renderView()

    expect(await screen.findByText('Power account')).toBeInTheDocument()
    expect(
      await screen.findByText('North Utility Plan — City Electric (ends 2027-01-01)'),
    ).toBeInTheDocument()
    expect(screen.queryByText(contractSlug)).not.toBeInTheDocument()
    expect(screen.getByText('Inactive contract')).toBeInTheDocument()
    expect(screen.getByText('No longer covers this location, needs relink')).toBeInTheDocument()
    expect(screen.getByText('Hosted on contract')).toBeInTheDocument()

    // Filter by credential type
    await user.click(screen.getByRole('combobox', { name: /Filter by credential type/i }))
    await user.click(await screen.findByRole('option', { name: /^Utility account$/i }))

    await waitFor(() => {
      expect(lastCredentialTypeQuery).toBe('utility_account')
    })
    expect(screen.getByText('Power account')).toBeInTheDocument()
    expect(screen.queryByText('Direct contract login')).not.toBeInTheDocument()
  })
})
