import { testApiBase } from '@/__tests__/test-utils'
import { AddExternalCredentialDialog } from '@/components/operational/AddExternalCredentialDialog'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { LocationResponse, VendorContractResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}))

const locNorth: LocationResponse = {
  id: 101,
  slug: 'locnorth12345678901234',
  orgId: 10,
  ownerOrgSlug: 'acmeorg',
  ownerName: 'Acme Hearing',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  name: 'North Clinic',
  type: 'physical',
  addressLine1: null,
  addressLine2: null,
  city: null,
  state: null,
  postalCode: null,
  country: 'US',
  phone: null,
  phoneExt: null,
  phoneType: null,
  email: null,
  clinicType: null,
  fax: null,
  website: null,
  taxId: null,
  squareFootage: null,
  treatmentRoomCount: null,
  internalCode: null,
  timeZone: 'America/Chicago',
  tenure: null,
  hasMortgage: null,
  occupiedSince: null,
  operatingSchedule: null,
  operationalStatus: null,
  acquiredDate: null,
  hours: [],
  openedOn: null,
  operatingUnitSlug: null,
  tagSlugs: [],
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const contractsFixture: VendorContractResponse[] = [
  {
    id: 50,
    slug: 'cpractice1234567890123',
    orgId: 10,
    ownerOrgSlug: 'acmeorg',
    ownerName: 'Acme Hearing',
    scope: 'practice',
    locationSlug: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    vendorSlug: 'v1',
    vendorName: 'City Power',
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
    description: 'Practice Power Plan',
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: '2027-06-30',
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    status: 'active',
    notes: null,
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    documentCount: 0,
    hasPendingDocument: false,
  },
  {
    id: 51,
    slug: 'clocnorth1234567890123',
    orgId: 10,
    ownerOrgSlug: 'acmeorg',
    ownerName: 'Acme Hearing',
    scope: 'location',
    locationSlug: locNorth.slug,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    vendorSlug: 'v2',
    vendorName: 'North HVAC',
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    contractType: 'hvac',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: 'North HVAC Lease',
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    status: 'active',
    notes: null,
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    documentCount: 0,
    hasPendingDocument: false,
  },
]

let lastCreateBody: unknown = null

const server = setupServer(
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
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([locNorth])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json(contractsFixture)),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () =>
    HttpResponse.json([{ id: 1, slug: 'vendorslug123456789012', name: 'Acme Vendor' }]),
  ),
  http.post(`${testApiBase}/api/external-credentials`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>
    lastCreateBody = body
    return HttpResponse.json(
      {
        id: 1,
        slug: 'newcred123456789012345',
        orgId: 10,
        hostType: body.hostType,
        hostSlug: body.hostSlug,
        hostLabel: 'North Clinic',
        credentialType: body.credentialType,
        credentialTypeUnknown: null,
        linkedContract:
          body.linkedContractSlug != null
            ? {
                visible: true,
                slug: String(body.linkedContractSlug),
                active: true,
                needsRelink: false,
              }
            : null,
        label: body.label,
        portalUrl: null,
        username: null,
        passwordPreview: '••••1234',
        passwordRotatedAt: '2026-01-01T00:00:00.000Z',
        notes: null,
        deactivatedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        canReveal: true,
        canWrite: true,
      },
      { status: 201 },
    )
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  lastCreateBody = null
  vi.mocked(toast.error).mockClear()
  vi.mocked(toast.success).mockClear()
})
afterAll(() => server.close())

function renderDialog() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AddExternalCredentialDialog open onOpenChange={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('AddExternalCredentialDialog (QVR-201 R1–R4)', () => {
  it('defaults to Practice or location, filters contracts dynamically, and submits credentialType + linkedContractSlug', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = await screen.findByRole('dialog')

    // Practice selected by default: only Practice Power Plan eligible (North HVAC Lease is location-scoped)
    await waitFor(() => {
      expect(
        within(dialog).getByRole('combobox', { name: /Practice or location/i }),
      ).toHaveTextContent(/Practice \(all locations\)/i)
    })

    // Switch to North Clinic location -> North HVAC Lease becomes eligible
    await user.click(within(dialog).getByRole('combobox', { name: /Practice or location/i }))
    await user.click(await screen.findByRole('option', { name: /North Clinic \(Location\)/i }))

    await user.click(within(dialog).getByRole('combobox', { name: /Linked contract/i }))
    await user.click(
      await screen.findByRole('option', { name: /North HVAC Lease — North HVAC \(no end date\)/i }),
    )

    await user.click(within(dialog).getByRole('combobox', { name: /Credential type/i }))
    await user.click(await screen.findByRole('option', { name: /^Utility account$/i }))

    await user.type(within(dialog).getByLabelText(/^Description$/i), 'North HVAC portal')
    await user.type(within(dialog).getByLabelText(/^Password$/i), 'supersecret1')
    await user.click(within(dialog).getByRole('button', { name: /^Save$/i }))

    await waitFor(() => {
      expect(lastCreateBody).toMatchObject({
        hostType: 'location',
        hostSlug: locNorth.slug,
        credentialType: 'utility_account',
        linkedContractSlug: 'clocnorth1234567890123',
        label: 'North HVAC portal',
      })
    })
  })

  it('switches to Other record mode and hides Linked contract picker (R4)', async () => {
    const user = userEvent.setup()
    renderDialog()
    const dialog = await screen.findByRole('dialog')

    await user.click(within(dialog).getByRole('button', { name: /Other record/i }))
    expect(
      within(dialog).queryByRole('combobox', { name: /Linked contract/i }),
    ).not.toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: /Record type/i })).toBeInTheDocument()
  })
})
