import { VendorContractList } from '@/components/operational/VendorContractList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { VendorContractResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const VENDOR_NAMES: Record<string, string> = {
  'renew-co': 'Renew Co',
  'plain-co': 'Plain Co',
}

function contract(
  partial: Partial<VendorContractResponse> & Pick<VendorContractResponse, 'slug' | 'vendorSlug'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    vendorName: VENDOR_NAMES[partial.vendorSlug] ?? null,
    vendorDeactivated: false,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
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

const renewing = contract({
  id: 1,
  slug: 'renews',
  vendorSlug: 'renew-co',
  autoRenew: true,
})
const plain = contract({
  id: 2,
  slug: 'plain',
  vendorSlug: 'plain-co',
  autoRenew: false,
})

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
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([renewing, plain])),
  http.get(`${testApiBase}/api/vendors`, () =>
    HttpResponse.json([
      { slug: 'renew-co', name: 'Renew Co', deactivatedAt: null },
      { slug: 'plain-co', name: 'Plain Co', deactivatedAt: null },
    ]),
  ),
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

describe('VendorContractList auto-renew', () => {
  it('shows Yes or a blank cell, filters to auto-renew rows, and opens Edit checked', async () => {
    const user = userEvent.setup()
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })

    expect(
      await screen.findByRole('button', { name: 'Sort Auto-renew ascending' }),
    ).toBeInTheDocument()
    const renewRow = (await screen.findByText('Renew Co')).closest('tr')
    const plainRow = screen.getByText('Plain Co').closest('tr')
    expect(renewRow).not.toBeNull()
    expect(plainRow).not.toBeNull()
    expect(within(renewRow as HTMLElement).getByText('Yes')).toBeInTheDocument()
    expect(within(plainRow as HTMLElement).queryByText('Yes')).toBeNull()

    const autoRenewTrigger = screen.getByRole('combobox', { name: 'Auto-renew' })
    expect(autoRenewTrigger).toHaveAttribute('id', 'contract-auto-renew-filter')
    expect(autoRenewTrigger).toHaveAttribute('aria-labelledby', 'contract-auto-renew-filter-label')
    expect(autoRenewTrigger).toHaveClass('w-full', 'sm:w-48')
    expect(autoRenewTrigger).not.toHaveClass('w-[8rem]')
    const autoRenewLabel = screen.getByText('Auto-renew', { selector: 'label' })
    expect(autoRenewLabel).toHaveAttribute('id', 'contract-auto-renew-filter-label')
    expect(autoRenewLabel).toHaveAttribute('for', 'contract-auto-renew-filter')
    expect(autoRenewLabel.parentElement).toHaveClass('space-y-2')

    await user.click(autoRenewTrigger)
    await user.click(await screen.findByRole('option', { name: 'Yes' }))
    await waitFor(() => {
      expect(screen.queryByText('Plain Co')).toBeNull()
    })
    expect(screen.getByText('Renew Co')).toBeInTheDocument()

    await user.click(
      within(screen.getByText('Renew Co').closest('tr') as HTMLElement).getByRole('button', {
        name: 'Edit',
      }),
    )
    expect(await screen.findByRole('checkbox', { name: 'Auto-renew' })).toBeChecked()
  })

  it('shows the auto-renew empty state when only Auto-renew narrows the list', async () => {
    const user = userEvent.setup()
    server.use(http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([plain])))
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })

    expect(await screen.findByText('Plain Co')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Auto-renew' }))
    await user.click(await screen.findByRole('option', { name: 'Yes' }))

    await waitFor(() => {
      expect(screen.queryByText('Plain Co')).toBeNull()
    })
    expect(screen.getByText('No contracts match')).toBeInTheDocument()
    expect(
      screen.getByText('No contracts are set to auto-renew. Choose All to see them.'),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('No contracts match these filters. Choose All to see them.'),
    ).toBeNull()
  })

  it('shows the combined-filter empty state when Auto-renew and Contract type leave no rows', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          contract({
            id: 1,
            slug: 'renews-rent',
            vendorSlug: 'renew-co',
            contractType: 'rent',
            autoRenew: true,
          }),
          contract({
            id: 2,
            slug: 'plain-hvac',
            vendorSlug: 'plain-co',
            contractType: 'hvac',
            autoRenew: false,
          }),
        ]),
      ),
    )
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })

    expect(await screen.findByText('Renew Co')).toBeInTheDocument()
    expect(screen.getByText('Plain Co')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Auto-renew' }))
    await user.click(await screen.findByRole('option', { name: 'Yes' }))

    await waitFor(() => {
      expect(screen.queryByText('Plain Co')).toBeNull()
    })
    expect(screen.getByText('Renew Co')).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Contract type' }))
    await user.click(await screen.findByRole('option', { name: 'HVAC' }))

    await waitFor(() => {
      expect(screen.queryByText('Renew Co')).toBeNull()
    })
    expect(screen.getByText('No contracts match')).toBeInTheDocument()
    expect(
      screen.getByText('No contracts match these filters. Choose All to see them.'),
    ).toBeInTheDocument()
    expect(
      screen.queryByText('No contracts are set to auto-renew. Choose All to see them.'),
    ).toBeNull()
    expect(
      screen.queryByText('No contracts of that type. Choose All types to see them.'),
    ).toBeNull()
  })
})
