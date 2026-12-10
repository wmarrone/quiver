import { VendorContractList } from '@/components/operational/VendorContractList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { VendorContractResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const VENDOR_NAMES: Record<string, string> = {
  'stored-vendor': 'Stored Supply',
  'pending-vendor': 'Pending Supply',
  'bare-vendor': 'Bare Supply',
}

function contract(
  partial: Partial<VendorContractResponse> &
    Pick<VendorContractResponse, 'slug' | 'vendorSlug' | 'documentCount' | 'hasPendingDocument'>,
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
    status: 'active',
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    steps: [],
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
  http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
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

describe('VendorContractList rolled-up names', () => {
  it('names a child-owned vendor and contact the caller cannot list, and never shows the slug', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          contract({
            slug: 'childlease',
            ownerOrgSlug: 'childpractice',
            ownerName: 'Child Practice',
            vendorSlug: 'childvendor01',
            vendorName: 'Child Lease Co',
            contactSlug: 'childcontact01',
            contactName: 'Pat Child',
            contactTitle: 'Office manager',
            documentCount: 0,
            hasPendingDocument: false,
          }),
          contract({
            slug: 'orphan',
            vendorSlug: 'orphanvendor01',
            vendorName: null,
            documentCount: 0,
            hasPendingDocument: false,
          }),
        ]),
      ),
    )
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/contracts'],
      path: '/contracts',
    })

    const row = await screen.findByRole('row', { name: /Child Lease Co/ })
    expect(screen.getByRole('row', { name: /Unknown vendor/ })).toBeInTheDocument()
    for (const slug of ['childvendor01', 'orphanvendor01', 'childcontact01']) {
      expect(screen.queryByText(slug)).not.toBeInTheDocument()
    }

    await user.click(within(row).getByText('Child Lease Co'))
    const detail = await screen.findByRole('dialog', { name: 'Rent / Lease' })
    expect(within(detail).getByText('Pat Child — Office manager')).toBeInTheDocument()
    expect(within(detail).queryByText('childcontact01')).not.toBeInTheDocument()

    await user.click(within(detail).getByRole('button', { name: 'Edit' }))
    const edit = await screen.findByRole('dialog', { name: 'Edit contract' })
    const visibleValues = () =>
      within(edit)
        .getAllByRole('combobox')
        .map((el) => (el as HTMLInputElement).value)
    await waitFor(() => {
      expect(visibleValues()).toContain('Child Lease Co')
    })
    expect(visibleValues()).toContain('Pat Child — Office manager')
    expect(visibleValues()).not.toContain('childvendor01')
    expect(visibleValues()).not.toContain('childcontact01')
  })
})

describe('VendorContractList detail sheet', () => {
  it('opens a read-only sheet from the row and not from a row action', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          contract({
            slug: 'stored',
            vendorSlug: 'stored-vendor',
            documentCount: 1,
            hasPendingDocument: false,
            description: 'Roof lease <b>not html</b>',
          }),
          contract({
            slug: 'retired',
            vendorSlug: 'bare-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            description: 'Retired lease',
            deactivatedAt: '2026-01-01T00:00:00.000Z',
          }),
        ]),
      ),
      http.get(`${testApiBase}/api/documents`, () =>
        HttpResponse.json([
          {
            slug: 'doc1',
            title: 'Lease PDF',
            status: 'stored',
            fileName: 'lease.pdf',
            documentType: 'contract',
            byteSize: '12',
          },
        ]),
      ),
    )
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/contracts'],
      path: '/contracts',
    })

    const stored = await screen.findByRole('row', { name: /Stored Supply/ })
    await user.click(within(stored).getByRole('button', { name: 'Docs' }))
    expect(await screen.findByRole('dialog', { name: 'Documents' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Rent / Lease' })).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByText('Stored Supply'))
    const detail = await screen.findByRole('dialog', { name: 'Rent / Lease' })
    expect(within(detail).getByText('Roof lease <b>not html</b>')).toBeInTheDocument()
    expect(within(detail).getByText('Lease PDF')).toBeInTheDocument()
    expect(within(detail).queryByRole('textbox')).not.toBeInTheDocument()

    await user.click(within(detail).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('dialog', { name: 'Edit contract' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(screen.getByText('Bare Supply'))
    const retired = await screen.findByRole('dialog', { name: 'Rent / Lease' })
    expect(within(retired).getByRole('button', { name: 'Edit' })).toBeDisabled()
    expect(within(retired).getByText(/Uploads stay closed/)).toBeInTheDocument()
  })

  it('shows the unknown contract type label in the detail sheet title and fact', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          contract({
            slug: 'unknown-type',
            vendorSlug: 'stored-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            contractType: null,
            contractTypeUnknown: 'Unknown (code 99)',
          }),
        ]),
      ),
    )
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/contracts'],
      path: '/contracts',
    })

    const row = await screen.findByRole('row', { name: /Stored Supply/ })
    expect(within(row).getByText('Unknown (code 99)')).toBeInTheDocument()

    await user.click(screen.getByText('Stored Supply'))
    const detail = await screen.findByRole('dialog', { name: 'Unknown (code 99)' })
    const contractTypeTerm = within(detail).getByText('Contract type')
    expect(contractTypeTerm.nextElementSibling).toHaveTextContent('Unknown (code 99)')
  })

  it('filters contract type in the browser without another list request', async () => {
    const user = userEvent.setup()
    let loads = 0
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () => {
        loads += 1
        return HttpResponse.json([
          contract({
            slug: 'lease',
            vendorSlug: 'stored-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            contractType: 'rent',
          }),
          contract({
            slug: 'service',
            vendorSlug: 'pending-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            contractType: 'hvac',
          }),
        ])
      }),
    )
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/contracts'],
      path: '/contracts',
    })

    expect(await screen.findByText('Stored Supply')).toBeInTheDocument()
    expect(screen.getByText('Pending Supply')).toBeInTheDocument()
    const loadsAfterFirstPaint = loads

    await user.click(screen.getByRole('combobox', { name: 'Contract type' }))
    await user.click(screen.getByRole('option', { name: 'Rent / Lease' }))

    await waitFor(() => {
      expect(screen.queryByText('Pending Supply')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Stored Supply')).toBeInTheDocument()
    expect(loads).toBe(loadsAfterFirstPaint)
  })

  it('shows description and dates as plain text, with a blank end date last either way', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          contract({
            slug: 'later',
            vendorSlug: 'stored-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            description: 'Later lease <b>not html</b>',
            endDate: '2027-06-01',
            renewalDate: '2027-05-01',
          }),
          contract({
            slug: 'sooner',
            vendorSlug: 'pending-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            description: 'Sooner lease',
            endDate: '2026-02-01',
            renewalDate: null,
          }),
          contract({
            slug: 'undated',
            vendorSlug: 'bare-vendor',
            documentCount: 0,
            hasPendingDocument: false,
            description: null,
            endDate: null,
            renewalDate: '2026-01-01',
          }),
        ]),
      ),
    )
    renderWithProviders(<VendorContractList />, {
      initialEntries: ['/contracts'],
      path: '/contracts',
    })

    const description = await screen.findByText('Later lease <b>not html</b>')
    expect(description.tagName).toBe('SPAN')
    expect(description).toHaveClass('truncate')
    expect(description.querySelector('b')).toBeNull()

    const table = screen.getByRole('table', { name: 'Contracts' })
    const order = () =>
      within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => within(row).getByRole('cell', { name: /Supply/ }).textContent)

    await user.click(screen.getByRole('button', { name: 'Sort End date ascending' }))
    expect(order()).toEqual(['Pending Supply', 'Stored Supply', 'Bare Supply'])

    await user.click(screen.getByRole('button', { name: 'Sort End date descending' }))
    expect(order()).toEqual(['Stored Supply', 'Pending Supply', 'Bare Supply'])
  })
})
