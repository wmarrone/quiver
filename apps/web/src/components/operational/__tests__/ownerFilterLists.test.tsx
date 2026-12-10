import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  makeEquipment,
  practiceSessionResult,
} from '@/components/operational/__tests__/equipmentTestFixtures'
import type { OpsLicenseResponse, VendorContractResponse } from '@quiver/types'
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

function makeContract(
  partial: Partial<VendorContractResponse> &
    Pick<VendorContractResponse, 'slug' | 'ownerOrgSlug' | 'ownerName'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    scope: 'practice',
    locationSlug: null,
    vendorSlug: 'v-1',
    vendorName: 'Vendor One',
    vendorDeactivated: false,
    contactSlug: null,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: partial.slug,
    amountCents: null,
    billingFrequency: null,
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    portalUrl: null,
    status: 'active',
    notes: null,
    documentCount: 0,
    hasPendingDocument: false,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    deactivatedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...partial,
  }
}

function makeLicense(
  partial: Partial<OpsLicenseResponse> &
    Pick<OpsLicenseResponse, 'slug' | 'licenseNumber' | 'ownerOrgSlug' | 'ownerName'>,
): OpsLicenseResponse {
  return {
    id: 1,
    orgId: 10,
    scope: 'practice',
    locationSlug: null,
    licenseType: 'business_operating',
    licenseTypeUnknown: null,
    issuingAuthority: 'State',
    issuedDate: null,
    expirationDate: '2027-01-01',
    renewalDate: null,
    status: 'active',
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

const server = setupServer(
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({ practices: [], selfOrgId: 10, selfOrgSlug: 'net-1', selfOrgName: 'Arrow' }),
  ),
  http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'net-1',
      ownerName: 'Arrow',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
  http.get(`${testApiBase}/api/org-profile/assignable-contacts`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'net-1',
      ownerName: 'Arrow',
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

async function chooseOwner(user: ReturnType<typeof userEvent.setup>, optionLabel: string) {
  const trigger = await screen.findByRole('combobox', { name: 'Owner' })
  await user.click(trigger)
  const listbox = await screen.findByRole('listbox')
  await user.click(within(listbox).getByRole('option', { name: optionLabel }))
}

describe('QVR-296-AC11, AC12, AC13, AC14: Owner filter across Contracts, Licenses, and Equipment', () => {
  it('QVR-296-AC11 & AC13 (Contracts): disambiguates ties, filters Network-wide & practices, combines with other filters & Load deactivated, with zero extra API calls', async () => {
    const user = userEvent.setup()
    const requests: string[] = []
    server.events.on('request:start', ({ request }) => {
      requests.push(new URL(request.url).pathname)
    })

    const activeRows = [
      makeContract({
        slug: 'c-net',
        ownerOrgSlug: 'net-1',
        ownerName: 'Arrow',
        scope: 'network',
        description: 'Net Lease',
        contractType: 'rent',
      }),
      makeContract({
        slug: 'c-a',
        ownerOrgSlug: 'prac-a',
        ownerName: 'Summit Hearing',
        description: 'Summit A Rent',
        contractType: 'rent',
      }),
      makeContract({
        slug: 'c-b',
        ownerOrgSlug: 'prac-b',
        ownerName: 'Summit Hearing',
        description: 'Summit B Ins',
        contractType: 'insurance',
      }),
      makeContract({
        slug: 'c-apex',
        ownerOrgSlug: 'prac-apex',
        ownerName: 'Apex Hearing',
        description: 'Apex Rent',
        contractType: 'rent',
      }),
    ]
    const deactRow = makeContract({
      slug: 'c-deact',
      ownerOrgSlug: 'prac-old',
      ownerName: 'Old Clinic',
      description: 'Archived Lease',
      deactivatedAt: '2026-01-02T00:00:00.000Z',
    })

    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, ({ request }) => {
        const inc = new URL(request.url).searchParams.get('includeDeactivated') === 'true'
        return HttpResponse.json(inc ? [...activeRows, deactRow] : activeRows)
      }),
    )

    renderWithProviders(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('Summit A Rent')).toBeInTheDocument())

    const countBeforeSelect = requests.length

    // Verify option order & P1 exact-label-tie disambiguation (visible names differ)
    // Even though /api/ops-scope/practices returned practices: [], options derive strictly from loaded rows
    await user.click(screen.getByRole('combobox', { name: 'Owner' }))
    const listbox = await screen.findByRole('listbox')
    const optionTexts = within(listbox)
      .getAllByRole('option')
      .map((el) => el.textContent)
    expect(optionTexts).toEqual([
      'All owners',
      'Network-wide',
      'Apex Hearing',
      'Summit Hearing (prac-a)',
      'Summit Hearing (prac-b)',
    ])

    await user.click(within(listbox).getByRole('option', { name: 'Summit Hearing (prac-a)' }))
    await waitFor(() => expect(within(table).queryByText('Summit B Ins')).not.toBeInTheDocument())
    expect(within(table).getByText('Summit A Rent')).toBeInTheDocument()
    expect(requests.length).toBe(countBeforeSelect)

    // AND-combine Owner (prac-a, rent only) + Contract type = Insurance -> empty with AC11 copy
    await user.click(screen.getByRole('combobox', { name: 'Contract type' }))
    await user.click(
      within(await screen.findByRole('listbox')).getByRole('option', { name: 'Insurance' }),
    )
    expect(await screen.findByText(/Choose All owners to see them\./)).toBeInTheDocument()

    // Reset Contract type to All types, then filter Network-wide
    await user.click(screen.getByRole('combobox', { name: 'Contract type' }))
    await user.click(
      within(await screen.findByRole('listbox')).getByRole('option', { name: 'All types' }),
    )
    await chooseOwner(user, 'Network-wide')
    await waitFor(() => expect(within(table).getByText('Net Lease')).toBeInTheDocument())
    expect(within(table).queryByText('Summit A Rent')).not.toBeInTheDocument()

    // Load deactivated adds prac-old; toggling it off drops prac-old and resets cleanly
    await user.click(screen.getByRole('switch', { name: 'Load deactivated' }))
    await chooseOwner(user, 'Old Clinic')
    expect(await screen.findByText('Archived Lease')).toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: 'Load deactivated' }))
    expect(await screen.findByText('Summit A Rent')).toBeInTheDocument()
    server.events.removeAllListeners()
  })

  it('QVR-296-AC11 (Licenses): filters Network-wide and tied practice owners cleanly and shows empty copy', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/location-tags`, () =>
        HttpResponse.json([
          {
            id: 1,
            slug: 'tag-west',
            orgId: 10,
            ownerOrgSlug: 'prac-a',
            ownerName: 'Summit Hearing',
            name: 'West',
            deactivatedAt: null,
          },
        ]),
      ),
      http.get(`${testApiBase}/api/locations`, () =>
        HttpResponse.json([
          {
            id: 1,
            slug: 'loc-a',
            orgId: 10,
            ownerOrgSlug: 'prac-a',
            ownerName: 'Summit Hearing',
            tagSlugs: ['tag-west'],
            name: 'Loc A',
          },
        ]),
      ),
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          makeLicense({
            slug: 'l-net',
            licenseNumber: 'NET-1',
            ownerOrgSlug: 'net-1',
            ownerName: 'Arrow',
            scope: 'network',
          }),
          makeLicense({
            slug: 'l-a',
            licenseNumber: 'SUM-A',
            ownerOrgSlug: 'prac-a',
            ownerName: 'Summit Hearing',
            scope: 'location',
            locationSlug: 'loc-a',
          }),
          makeLicense({
            slug: 'l-b',
            licenseNumber: 'SUM-B',
            ownerOrgSlug: 'prac-b',
            ownerName: 'Summit Hearing',
          }),
        ]),
      ),
    )

    renderWithProviders(<OpsLicenseList />)
    const table = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(table).getByText('SUM-A')).toBeInTheDocument())

    await chooseOwner(user, 'Summit Hearing (prac-b)')
    await waitFor(() => expect(within(table).queryByText('SUM-A')).not.toBeInTheDocument())
    expect(within(table).getByText('SUM-B')).toBeInTheDocument()

    // Combine Owner (prac-b) + Location tag (West, only on loc-a) -> empty state with AC11 copy
    await user.click(screen.getByRole('combobox', { name: 'Location tag' }))
    await user.click(
      within(await screen.findByRole('listbox')).getByRole('option', { name: 'West' }),
    )
    expect(await screen.findByText(/Choose All owners to see them\./)).toBeInTheDocument()

    await user.click(screen.getByRole('combobox', { name: 'Location tag' }))
    await user.click(
      within(await screen.findByRole('listbox')).getByRole('option', { name: 'All location tags' }),
    )
    await chooseOwner(user, 'Network-wide')
    await waitFor(() => expect(within(table).getByText('NET-1')).toBeInTheDocument())
    expect(within(table).queryByText('SUM-B')).not.toBeInTheDocument()
  })

  it('QVR-296-AC11 (Equipment): filters tied practice owners and AND-combines with Location tag with AC11 empty copy', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/location-tags`, () =>
        HttpResponse.json([
          {
            id: 1,
            slug: 'tag-west',
            orgId: 10,
            ownerOrgSlug: 'prac-a',
            ownerName: 'Summit Hearing',
            name: 'West',
            deactivatedAt: null,
          },
        ]),
      ),
      http.get(`${testApiBase}/api/locations`, () =>
        HttpResponse.json([
          {
            id: 1,
            slug: 'loc-a',
            orgId: 10,
            ownerOrgSlug: 'prac-a',
            ownerName: 'Summit Hearing',
            tagSlugs: ['tag-west'],
            name: 'Loc A',
          },
        ]),
      ),
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'eq-a',
            make: 'GSI',
            model: 'Alpha',
            category: 'audiology',
            ownerOrgSlug: 'prac-a',
            ownerName: 'Summit Hearing',
            locationSlugs: ['loc-a'],
          }),
          makeEquipment({
            id: 2,
            slug: 'eq-b',
            make: 'Dell',
            model: 'Beta',
            category: 'business',
            equipmentType: 'computer',
            ownerOrgSlug: 'prac-b',
            ownerName: 'Summit Hearing',
            locationSlugs: [],
          }),
        ]),
      ),
    )

    renderWithProviders(<EquipmentManagementView />)
    const table = await screen.findByRole('table', { name: 'Equipment management' })
    await waitFor(() => expect(within(table).getByText('GSI Alpha')).toBeInTheDocument())

    await chooseOwner(user, 'Summit Hearing (prac-b)')
    await waitFor(() => expect(within(table).queryByText('GSI Alpha')).not.toBeInTheDocument())
    expect(within(table).getByText('Dell Beta')).toBeInTheDocument()

    // Combine Owner (prac-b) + Location tag (West, only on loc-a) -> empty state with AC11 copy
    await user.click(screen.getByRole('combobox', { name: 'Location tag' }))
    await user.click(
      within(await screen.findByRole('listbox')).getByRole('option', { name: 'West' }),
    )
    expect(await screen.findByText(/Choose All owners to see them\./)).toBeInTheDocument()

    await chooseOwner(user, 'All owners')
    await waitFor(() => expect(within(table).getByText('GSI Alpha')).toBeInTheDocument())
  })

  it('QVR-296-AC12: hides Owner filter when scoped by context or <=1 owner, and resets pagination from Page 2 to Page 1', async () => {
    const user = userEvent.setup()
    const twoOwners = [
      makeContract({ slug: 'c-1', ownerOrgSlug: 'prac-a', ownerName: 'Alpha' }),
      makeContract({ slug: 'c-2', ownerOrgSlug: 'prac-b', ownerName: 'Beta' }),
    ]
    server.use(http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json(twoOwners)))

    // Hidden on practice, location, and OU scoped pages
    for (const context of [
      { practiceSlug: 'prac-a' },
      { locationSlug: 'loc-1' },
      { operatingUnitSlug: 'ou-1' },
    ]) {
      const { unmount } = renderWithProviders(<VendorContractList context={context} />)
      await screen.findByRole('table', { name: 'Contracts' })
      expect(screen.queryByRole('combobox', { name: 'Owner' })).not.toBeInTheDocument()
      unmount()
    }

    // Hidden when only 1 distinct owner
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([twoOwners[0]!])),
    )
    const single = renderWithProviders(<VendorContractList />)
    await screen.findByRole('table', { name: 'Contracts' })
    expect(screen.queryByRole('combobox', { name: 'Owner' })).not.toBeInTheDocument()
    single.unmount()

    // Pagination reset: 30 rows -> go to Page 2 -> select Owner -> back on Page 1
    const thirtyRows = Array.from({ length: 30 }, (_, i) =>
      makeContract({
        id: i + 1,
        slug: `c-${i}`,
        ownerOrgSlug: i < 20 ? 'prac-a' : 'prac-b',
        ownerName: i < 20 ? 'Alpha' : 'Beta',
        description: `Row ${String(i).padStart(2, '0')}`,
      }),
    )
    server.use(http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json(thirtyRows)))
    renderWithProviders(<VendorContractList />)
    await screen.findByText(/30 rows · Page 1 of 2/)
    await user.click(screen.getByRole('button', { name: /go to next page/i }))
    await screen.findByText(/30 rows · Page 2 of 2/)

    await chooseOwner(user, 'Beta')
    await screen.findByText('10 rows')
    expect(screen.getByText('Row 29')).toBeInTheDocument()
  })
})
