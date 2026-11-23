import { VendorContractList } from '@/components/operational/VendorContractList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { VendorContractResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

function contract(
  partial: Pick<
    VendorContractResponse,
    'slug' | 'vendorSlug' | 'documentCount' | 'hasPendingDocument'
  >,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    contractType: 'rent',
    insuranceType: null,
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
    portalUrl: null,
    status: 'active',
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

const contracts = [
  contract({
    slug: 'stored',
    vendorSlug: 'stored-vendor',
    documentCount: 2,
    hasPendingDocument: false,
  }),
  contract({
    slug: 'pending',
    vendorSlug: 'pending-vendor',
    documentCount: 0,
    hasPendingDocument: true,
  }),
  contract({
    slug: 'bare',
    vendorSlug: 'bare-vendor',
    documentCount: 0,
    hasPendingDocument: false,
  }),
]

const server = setupServer(
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json(contracts)),
  http.get(`${testApiBase}/api/vendors`, () =>
    HttpResponse.json([
      { slug: 'stored-vendor', name: 'Stored Supply' },
      { slug: 'pending-vendor', name: 'Pending Supply' },
      { slug: 'bare-vendor', name: 'Bare Supply' },
    ]),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [],
      selfOrgId: 10,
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

describe('VendorContractList documents', () => {
  it('shows a stored count and pending marker, and filters on the stored count', async () => {
    const user = userEvent.setup()
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/contracts'],
      path: '/contracts',
    })

    expect(await screen.findByRole('button', { name: 'Sort Doc ascending' })).toBeInTheDocument()
    const stored = await screen.findByRole('row', { name: /Stored Supply/ })
    const pending = screen.getByRole('row', { name: /Pending Supply/ })
    const bare = screen.getByRole('row', { name: /Bare Supply/ })
    expect(within(stored).getByText('2')).toBeInTheDocument()
    expect(within(stored).queryByText('Pending')).not.toBeInTheDocument()
    expect(within(pending).getByText('0')).toBeInTheDocument()
    expect(within(pending).getByText('Pending')).toBeInTheDocument()
    expect(within(bare).getByText('0')).toBeInTheDocument()
    expect(within(bare).queryByText('Pending')).not.toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Documents' }))
    await user.click(screen.getByRole('option', { name: 'No document' }))

    await waitFor(() => {
      expect(screen.queryByRole('row', { name: /Stored Supply/ })).not.toBeInTheDocument()
    })
    const pendingAfter = screen.getByRole('row', { name: /Pending Supply/ })
    expect(pendingAfter).toBeInTheDocument()
    expect(within(pendingAfter).getByText('Pending')).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Bare Supply/ })).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Documents' }))
    await user.click(screen.getByRole('option', { name: 'Has document' }))

    await waitFor(() => {
      expect(screen.getByRole('row', { name: /Stored Supply/ })).toBeInTheDocument()
    })
    expect(screen.queryByRole('row', { name: /Pending Supply/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('row', { name: /Bare Supply/ })).not.toBeInTheDocument()
  })
})
