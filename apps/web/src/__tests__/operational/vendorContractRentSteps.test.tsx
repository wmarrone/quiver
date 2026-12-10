import { VendorContractList } from '@/components/operational/VendorContractList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { VendorContractResponse } from '@quiver/types'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const NOW = new Date('2026-06-15T12:00:00.000Z')

function contract(
  partial: Partial<VendorContractResponse> & Pick<VendorContractResponse, 'slug'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: partial.slug,
    vendorName: partial.slug,
    vendorDeactivated: false,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: null,
    amountCents: '100000',
    billingFrequency: 'monthly',
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactSlug: null,
    portalUrl: null,
    status: null,
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    documentCount: 0,
    hasPendingDocument: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    steps: [],
    ...partial,
  }
}

const september = contract({
  id: 1,
  slug: 'september',
  steps: [{ slug: 's1', effectiveDate: '2026-09-01', amountCents: '110000', note: null }],
})
const january = contract({
  id: 2,
  slug: 'january',
  steps: [{ slug: 's2', effectiveDate: '2027-01-15', amountCents: '120000', note: null }],
})
const blank = contract({ id: 3, slug: 'blank' })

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
        orgSlug: 'hub',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: false,
        homeUserId: 1,
        homeOrgId: 1,
        homeOrgType: 2,
        homeIsAdmin: true,
        operationalScopeOrgCount: 1,
      },
      impersonation: null,
    }),
  ),
  http.get(`${testApiBase}/api/vendor-contracts`, () =>
    HttpResponse.json([january, blank, september]),
  ),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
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
    HttpResponse.json({ ownerOrgSlug: 'hub', ownerName: 'Hub', contacts: [] }),
  ),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [{ orgSlug: 'hub', name: 'Hub', orgType: 2 }],
      selfOrgId: 1,
      selfOrgSlug: 'hub',
      selfName: 'Hub',
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function dateCells(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[6]?.textContent ?? '')
}

describe('VendorContractList next rent step', () => {
  it('QVR-200-AC20 sorts the plain date after Auto-renew and hides Owner in a practice context', async () => {
    const user = userEvent.setup()
    renderWithProviders(<VendorContractList now={NOW} />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })
    expect(
      await screen.findByRole('button', { name: 'Sort Next rent step ascending' }),
    ).toBeInTheDocument()
    const headers = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? '')
      .filter((label) => label.startsWith('Sort '))
      .map((label) => label.replace(/^Sort /, '').replace(/ (ascending|descending)$/, ''))
    expect(headers).toEqual([
      'Type',
      'Description',
      'Vendor',
      'End date',
      'Renewal date',
      'Auto-renew',
      'Next rent step',
      'Owner',
      'Scope',
      'Status',
      'Active',
      'Doc',
    ])
    expect(screen.getByText('Actions')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sort Next rent step ascending' }))
    expect(dateCells()).toEqual(['2026-09-01', '2027-01-15', ''])
    await user.click(screen.getByRole('button', { name: 'Sort Next rent step descending' }))
    expect(dateCells()).toEqual(['2027-01-15', '2026-09-01', ''])
    expect(screen.queryByText('Due')).toBeNull()
    expect(screen.queryByText('Overdue')).toBeNull()
  })

  it('QVR-200-AC20 hides Owner when the list is already inside a practice', async () => {
    renderWithProviders(<VendorContractList now={NOW} context={{ practiceSlug: 'hub' }} />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })
    expect(
      await screen.findByRole('button', { name: 'Sort Next rent step ascending' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sort Owner ascending' })).toBeNull()
  })
})
