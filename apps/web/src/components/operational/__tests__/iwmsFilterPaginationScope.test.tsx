import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { OperationalLocationList } from '@/components/operational/OperationalLocationList'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  makeEquipment,
  practiceSessionResult,
} from '@/components/operational/__tests__/equipmentTestFixtures'
import type { LocationResponse, VendorContractResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(() => 'Arrow Network'),
}))

vi.mock('@/hooks/useSession', () => ({ useSessionQuery: () => mockSessionQuery() }))
vi.mock('@/hooks/useActiveOrgName', () => ({ useActiveOrgName: () => mockActiveOrgName() }))

function makeContract120(i: number): VendorContractResponse {
  const isTarget = i === 115
  return {
    id: i + 1,
    slug: `vc-${i}`,
    orgId: isTarget ? 20 : 10,
    ownerOrgSlug: isTarget ? 'prac-z' : 'prac-a',
    ownerName: isTarget ? 'Zeta Practice' : 'Alpha Practice',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: `v-${i}`,
    vendorName: isTarget ? 'Needle Vendor 115' : `Vendor ${String(i).padStart(3, '0')}`,
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    contractType: isTarget ? 'insurance' : 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: isTarget ? 'Needle Contract 115' : `Contract ${String(i).padStart(3, '0')}`,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: isTarget,
    cancellationNoticeDays: null,
    accountNumber: null,
    portalUrl: null,
    status: 'active',
    notes: null,
    documentCount: isTarget ? 1 : 0,
    hasPendingDocument: false,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

function makeLocation120(i: number): LocationResponse {
  const isTarget = i === 119
  return {
    id: i + 1,
    slug: `loc-${i}`,
    orgId: 10,
    ownerOrgSlug: 'prac-a',
    ownerName: 'Alpha Practice',
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    operatingUnitSlug: null,
    tagSlugs: [],
    name: isTarget ? 'Zebra Beacon Clinic' : `Clinic ${String(i).padStart(3, '0')}`,
    type: 'physical',
    clinicType: null,
    operationalStatus: 'open',
    tenure: null,
    hasMortgage: null,
    occupiedSince: null,
    operatingSchedule: null,
    squareFootage: null,
    treatmentRoomCount: null,
    addressLine1: null,
    addressLine2: null,
    city: isTarget ? 'Zebraville' : 'Tulsa',
    state: 'OK',
    postalCode: '74101',
    country: 'US',
    phone: null,
    phoneExt: null,
    phoneType: null,
    email: null,
    fax: null,
    website: null,
    taxId: null,
    internalCode: null,
    timeZone: null,
    acquiredDate: null,
    hours: [],
    openedOn: null,
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

const server = setupServer(
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [],
      selfOrgId: 10,
      selfOrgSlug: 'prac-a',
      selfOrgName: 'Alpha Practice',
    }),
  ),
  http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'prac-a',
      ownerName: 'Alpha Practice',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
  http.get(`${testApiBase}/api/org-profile/assignable-contacts`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'prac-a',
      ownerName: 'Alpha Practice',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  mockSessionQuery.mockReturnValue(practiceSessionResult)
})
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

async function selectByLabel(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string,
) {
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(within(await screen.findByRole('listbox')).getByRole('option', { name: option }))
}

describe('QVR-296-AC10: IWMS filters scan the entire loaded dataset across all pages (120 rows)', () => {
  it('Contracts (120 rows): toolbar filters, Owner, and Search match row #115 at page sizes 10, 25, and 50', async () => {
    const user = userEvent.setup()
    const rows = Array.from({ length: 120 }, (_, i) => makeContract120(i))
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json(rows)),
      http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
    )

    renderWithProviders(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await screen.findByText(/120 rows · Page 1 of 5/)
    expect(within(table).queryByText('Needle Contract 115')).not.toBeInTheDocument()

    // Test at page sizes 10, 25, and 50
    for (const [size, expectedPages] of [
      ['10', /120 rows · Page 1 of 12/],
      ['50', /120 rows · Page 1 of 3/],
      ['25', /120 rows · Page 1 of 5/],
    ] as const) {
      await selectByLabel(user, 'Rows per page', size)
      await screen.findByText(expectedPages)

      // Contract type filter finds row 115 across all pages
      await selectByLabel(user, 'Contract type', 'Insurance')
      await waitFor(() =>
        expect(within(table).getByText('Needle Contract 115')).toBeInTheDocument(),
      )
      await selectByLabel(user, 'Contract type', 'All types')

      // Documents filter finds row 115
      await selectByLabel(user, 'Documents', 'Has document')
      await waitFor(() =>
        expect(within(table).getByText('Needle Contract 115')).toBeInTheDocument(),
      )
      await selectByLabel(user, 'Documents', 'All')

      // Auto-renew filter finds row 115
      await selectByLabel(user, 'Auto-renew', 'Yes')
      await waitFor(() =>
        expect(within(table).getByText('Needle Contract 115')).toBeInTheDocument(),
      )
      await selectByLabel(user, 'Auto-renew', 'All')

      // Owner filter finds row 115
      await selectByLabel(user, 'Owner', 'Zeta Practice')
      await waitFor(() =>
        expect(within(table).getByText('Needle Contract 115')).toBeInTheDocument(),
      )
      await selectByLabel(user, 'Owner', 'All owners')
    }

    // Global Search finds row 115 past page 1
    const search = screen.getByPlaceholderText('Search contracts…')
    await user.type(search, 'Needle Contract 115')
    await waitFor(() => expect(within(table).getByText('Needle Contract 115')).toBeInTheDocument())
  }, 30_000)

  it('Equipment (120 rows): Item column filter finds row #118 beyond Page 1', async () => {
    const user = userEvent.setup()
    const rows = Array.from({ length: 120 }, (_, i) =>
      makeEquipment({
        id: i + 1,
        slug: `eq-${i}`,
        make: i === 118 ? 'Zircon' : `Alpha${String(i).padStart(3, '0')}`,
        model: i === 118 ? 'DeepScan99' : 'Unit',
      }),
    )
    server.use(
      http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json(rows)),
      http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
    )

    renderWithProviders(<EquipmentManagementView />)
    const table = await screen.findByRole('table', { name: 'Equipment management' })
    await screen.findByText(/120 rows · Page 1 of 5/)
    expect(within(table).queryByText('Zircon DeepScan99')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Filter Item' }))
    const itemFilter = await screen.findByPlaceholderText('Search item…')
    await user.type(itemFilter, 'DeepScan99')
    await waitFor(() => expect(within(table).getByText('Zircon DeepScan99')).toBeInTheDocument())
  })

  it('Locations (120 rows): Location and City column filters find row #119 beyond Page 1', async () => {
    const user = userEvent.setup()
    const rows = Array.from({ length: 120 }, (_, i) => makeLocation120(i))
    server.use(
      http.get(`${testApiBase}/api/locations`, () => HttpResponse.json(rows)),
      http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
    )

    renderWithProviders(<OperationalLocationList />)
    const table = await screen.findByRole('table', { name: 'Locations' })
    await screen.findByText(/120 rows · Page 1 of 5/)
    expect(within(table).queryByText('Zebra Beacon Clinic')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Filter Location' }))
    const locFilter = await screen.findByPlaceholderText('Search location…')
    await user.type(locFilter, 'Zebra Beacon')
    await waitFor(() => expect(within(table).getByText('Zebra Beacon Clinic')).toBeInTheDocument())

    await user.clear(locFilter)
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Filter City' }))
    const cityFilter = await screen.findByPlaceholderText('Search city…')
    await user.type(cityFilter, 'Zebraville')
    await waitFor(() => expect(within(table).getByText('Zebra Beacon Clinic')).toBeInTheDocument())
  })
})
