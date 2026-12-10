import { OpsLicenseForm } from '@/components/operational/OpsLicenseForm'
import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { VendorContractForm } from '@/components/operational/VendorContractForm'
import { VendorContractList } from '@/components/operational/VendorContractList'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { OpsLicenseResponse, VendorContractResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'u',
        email: 'u@example.com',
        firstName: 'T',
        lastName: 'U',
        orgId: 1,
        orgSlug: 'org',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 1,
        homeOrgType: 2,
        homeIsAdmin: true,
        operationalScopeOrgCount: 1,
        isPracticeGroup: false,
      },
      impersonation: null,
    }),
  ),
  http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'hub',
      ownerName: 'Hub',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
  http.get(`${testApiBase}/api/org-profile/assignable-contacts`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'hub',
      ownerName: 'Hub',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        {
          orgId: 1,
          orgSlug: 'org',
          name: 'Test Org',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: true,
        },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'org',
      selfName: 'Test Org',
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    }),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderOpen(ui: ReactElement) {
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

function contract(partial: Partial<VendorContractResponse> = {}): VendorContractResponse {
  return {
    id: 1,
    slug: 'c1',
    orgId: 1,
    ownerOrgSlug: 'org',
    ownerName: 'Test Org',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: 'vend01',
    vendorName: 'Acme Leasing',
    vendorDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: null,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    status: null,
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    documentCount: 0,
    hasPendingDocument: false,
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    steps: [],
    ...partial,
  }
}

function license(partial: Partial<OpsLicenseResponse> = {}): OpsLicenseResponse {
  return {
    id: 1,
    slug: 'l1',
    orgId: 1,
    ownerOrgSlug: 'org',
    ownerName: 'Test Org',
    scope: 'practice',
    locationSlug: null,
    licenseType: 'business_operating',
    licenseTypeUnknown: null,
    issuingAuthority: null,
    licenseNumber: 'LIC-1',
    issuedDate: null,
    expirationDate: null,
    renewalDate: null,
    status: null,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    portalUrl: null,
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  }
}

async function openSelect(name: string) {
  const user = userEvent.setup()
  await user.click(await screen.findByRole('combobox', { name }))
  return user
}

describe('contract, insurance, and license type dropdowns', () => {
  it('shows the new names, keeps Other last, and shows insurance only for insurance', async () => {
    renderOpen(<VendorContractForm open onOpenChange={() => {}} contract={null} />)
    expect(await screen.findByText('Add contract')).toBeInTheDocument()
    expect(screen.queryByText('Insurance type')).not.toBeInTheDocument()

    await openSelect('Contract type')
    for (const name of [
      'Payer agreement',
      'Marketing / advertising',
      'Practice software',
      'IT services',
      'Referral partnership',
      'Equipment rental',
      'PEO (professional employer organization)',
      'Debt / financing',
      'OEM supply / purchase commitment',
    ]) {
      expect(screen.getByRole('option', { name })).toBeInTheDocument()
    }
    const contractOptions = screen.getAllByRole('option')
    expect(contractOptions.at(-1)).toHaveTextContent('Other')
    expect(
      screen.queryByRole('option', { name: 'Directors & officers (D&O)' }),
    ).not.toBeInTheDocument()

    const user = userEvent.setup()
    await user.click(screen.getByRole('option', { name: 'Insurance' }))
    expect(screen.getByText('Insurance type')).toBeInTheDocument()

    await openSelect('Insurance type')
    expect(screen.getByRole('option', { name: 'Directors & officers (D&O)' })).toBeInTheDocument()
    expect(
      screen.getByRole('option', { name: 'Professional liability / malpractice' }),
    ).toBeInTheDocument()
    const insuranceOptions = screen.getAllByRole('option')
    expect(insuranceOptions.at(-1)).toHaveTextContent('Other')
  })

  it('shows the new license names with Other last', async () => {
    renderOpen(<OpsLicenseForm open onOpenChange={() => {}} license={null} />)
    expect(await screen.findByText('Add license')).toBeInTheDocument()
    await openSelect('License type')
    expect(screen.getByRole('option', { name: 'Consumer credit' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Alarm permit' })).toBeInTheDocument()
    expect(screen.getAllByRole('option').at(-1)).toHaveTextContent('Other')
  })

  it('shows an unknown stored contract code on the list and the edit form', async () => {
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          contract(),
          contract({
            id: 2,
            slug: 'c-unknown',
            contractType: null,
            contractTypeUnknown: 'Unknown (code 99)',
            insuranceTypeUnknown: 'Unknown (code 21)',
          }),
        ]),
      ),
    )
    renderOpen(<VendorContractList />)
    expect(await screen.findByText('Rent / Lease')).toBeInTheDocument()
    expect(screen.getByText('Unknown (code 99)')).toBeInTheDocument()

    const user = userEvent.setup()
    const row = screen.getByText('Unknown (code 99)').closest('tr')
    expect(row).not.toBeNull()
    await user.click(within(row as HTMLElement).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByText('Unknown (code 21)')).toBeInTheDocument()
  })

  it('shows an unknown stored license code on the list and the edit form', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          license(),
          license({
            id: 2,
            slug: 'l-unknown',
            licenseNumber: 'LIC-UNKNOWN',
            licenseType: null,
            licenseTypeUnknown: 'Unknown (code 13)',
          }),
        ]),
      ),
    )
    renderOpen(<OpsLicenseList />)
    expect(await screen.findByText('Business operating')).toBeInTheDocument()
    expect(screen.getByText('Unknown (code 13)')).toBeInTheDocument()
    expect(screen.getByText('LIC-UNKNOWN')).toBeInTheDocument()

    const user = userEvent.setup()
    const row = screen.getByText('Unknown (code 13)').closest('tr')
    expect(row).not.toBeNull()
    await user.click(within(row as HTMLElement).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByText('Edit license')).toBeInTheDocument()
    expect(screen.getAllByText('Unknown (code 13)').length).toBeGreaterThan(1)
  })
})
