import { renderWithProviders as renderRoute, testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import ContactsRoute from '@/routes/operational/contacts'
import ContractsRoute from '@/routes/operational/contracts'
import LicensesRoute from '@/routes/operational/licenses'
import LocationsRoute from '@/routes/operational/locations'
import LocationDetailRoute from '@/routes/operational/locations/[slug]'
import PracticesRoute from '@/routes/operational/practices'
import PracticeDetailRoute from '@/routes/operational/practices/[slug]'
import OperatingUnitsRoute from '@/routes/operational/operating-units'
import OperatingUnitDetailRoute from '@/routes/operational/operating-units/[slug]'
import LocationTagsRoute from '@/routes/operational/location-tags'
import LocationTagDetailRoute from '@/routes/operational/location-tags/[slug]'
import VendorsRoute from '@/routes/operational/vendors'
import PracticeProfileRoute from '@/routes/org-profile/index'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(() => 'Practice Org'),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockSessionQuery(),
}))

vi.mock('@/hooks/useActiveOrgName', () => ({
  useActiveOrgName: () => mockActiveOrgName(),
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

const hubLocation = {
  id: 1,
  slug: 'hub-main',
  orgId: 10,
  ownerOrgSlug: 'hub',
  ownerName: 'Hub Practice',
  ownerEhrSystem: 1,
  ownerEhrPracticeId: '1333',
  name: 'Hub Main',
  type: 'physical',
  addressLine1: '100 Main St',
  addressLine2: null,
  city: 'Austin',
  state: 'TX',
  postalCode: '78701',
  country: 'US',
  phone: null,
  clinicType: null,
  fax: null,
  website: null,
  taxId: null,
  squareFootage: 2400,
  treatmentRoomCount: 2,
  internalCode: null,
  timeZone: null,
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
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/org-profile`, () => HttpResponse.json(emptyProfile)),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([hubLocation])),
  http.get(`${testApiBase}/api/locations/:slug`, ({ params }) => {
    if (params.slug === 'hub-main') return HttpResponse.json(hubLocation)
    return HttpResponse.json({ title: 'Not found' }, { status: 404 })
  }),
  http.get(`${testApiBase}/api/operating-units`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'midwest',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Practice',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Midwest Region',
        code: 'MW',
        kind: 'leaf',
        memberLeafUnits: [],
        memberLocations: [],
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]),
  ),
  http.get(`${testApiBase}/api/operating-units/:slug`, ({ params }) => {
    if (params.slug === 'midwest') {
      return HttpResponse.json({
        id: 1,
        slug: 'midwest',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Practice',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Midwest Region',
        code: 'MW',
        kind: 'leaf',
        memberLeafUnits: [],
        memberLocations: [],
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      })
    }
    return HttpResponse.json({ title: 'Not found' }, { status: 404 })
  }),
  http.get(`${testApiBase}/api/location-tags`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'ohio',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Practice',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Ohio market',
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]),
  ),
  http.get(`${testApiBase}/api/location-tags/:slug`, ({ params }) => {
    if (params.slug === 'ohio') {
      return HttpResponse.json({
        id: 1,
        slug: 'ohio',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Practice',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Ohio market',
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      })
    }
    return HttpResponse.json({ title: 'Not found' }, { status: 404 })
  }),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/external-credentials`, () => HttpResponse.json([])),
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
          orgId: 10,
          orgSlug: 'hub',
          name: 'Hub Practice',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: false,
        },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'net',
      selfName: 'Network',
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 1,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function mockPracticeSession(
  overrides: { orgSlug?: string; operationalScopeOrgCount?: number } = {},
) {
  mockSessionQuery.mockReturnValue({
    data: {
      principal: {
        id: 1,
        slug: 'user-1',
        email: 'a@b.com',
        firstName: 'A',
        lastName: 'B',
        orgId: 10,
        orgSlug: overrides.orgSlug ?? 'practice-org',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 2,
        homeIsAdmin: true,
        operationalScopeOrgCount: overrides.operationalScopeOrgCount ?? 1,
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
    expect(screen.getByText(/Organization: Practice Org/i)).toBeInTheDocument()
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
    expect(screen.getByText(/Organization: Practice Org/i)).toBeInTheDocument()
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
    expect(screen.getByText(/Organization: Practice Org/i)).toBeInTheDocument()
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
    expect(screen.getByText(/Organization: Practice Org/i)).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Add equipment/i })).toBeInTheDocument(),
    )
    expect(screen.getByText(/No equipment yet/i)).toBeInTheDocument()
    expect(screen.queryByText(/^Category$/)).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Import$/i })).toHaveAttribute(
      'href',
      '/operational/equipment/audiology/import',
    )
  })

  it('renders business equipment page', async () => {
    mockPracticeSession()
    renderWithProviders(<EquipmentManagementView category="business" />)

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /Business equipment/i })).toBeInTheDocument(),
    )
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Add equipment/i })).toBeInTheDocument(),
    )
    expect(screen.getByText(/No equipment yet/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Import$/i })).toHaveAttribute(
      'href',
      '/operational/equipment/business/import',
    )
  })

  it('renders practices list page', async () => {
    mockPracticeSession()
    renderRoute(<PracticesRoute />, {
      initialEntries: ['/operational/practices'],
      path: '/operational/practices',
    })

    expect(screen.getByRole('heading', { name: /^Practices$/i })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Hub Practice')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Hub Practice' })).toHaveAttribute(
      'href',
      '/operational/practices/hub',
    )
  })

  it('renders operating units list page', async () => {
    mockPracticeSession()
    renderRoute(<OperatingUnitsRoute />, {
      initialEntries: ['/operational/operating-units'],
      path: '/operational/operating-units',
    })

    expect(screen.getByRole('heading', { name: /^Operating units$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add operating unit/i })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Midwest Region')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Midwest Region' })).toHaveAttribute(
      'href',
      '/operational/operating-units/midwest',
    )
  })

  it('renders location tags list page', async () => {
    mockPracticeSession()
    renderRoute(<LocationTagsRoute />, {
      initialEntries: ['/operational/location-tags'],
      path: '/operational/location-tags',
    })

    expect(screen.getByRole('heading', { name: /^Location tags$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add location tag/i })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('Ohio market')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Ohio market' })).toHaveAttribute(
      'href',
      '/operational/location-tags/ohio',
    )
  })

  it('renders location tag detail with assign locations', async () => {
    mockPracticeSession()
    renderRoute(<LocationTagDetailRoute />, {
      initialEntries: ['/operational/location-tags/ohio'],
      path: '/operational/location-tags/:slug',
    })

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Ohio market' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Assign locations/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Location tags' })).toHaveAttribute(
      'href',
      '/operational/location-tags',
    )
  })

  it('renders operating unit detail dashboard sections', async () => {
    mockPracticeSession()
    // Assign the smoke-test location to the unit so the Sites section has a card.
    server.use(
      http.get(`${testApiBase}/api/locations`, () =>
        HttpResponse.json([{ ...hubLocation, operatingUnitSlug: 'midwest' }]),
      ),
    )
    renderRoute(<OperatingUnitDetailRoute />, {
      initialEntries: ['/operational/operating-units/midwest'],
      path: '/operational/operating-units/:slug',
    })

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Midwest Region' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /^Edit$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Deactivate$/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Assign locations/i })).toBeInTheDocument()
    const sites = document.getElementById('section-locations')
    expect(sites).toBeTruthy()
    expect(within(sites!).queryByRole('button', { name: /Add location/i })).not.toBeInTheDocument()
    expect(
      within(sites!).queryByRole('button', { name: /Expand Locations/i }),
    ).not.toBeInTheDocument()
    expect(within(sites!).queryByRole('button', { name: /Manage all/i })).not.toBeInTheDocument()
    await waitFor(() => expect(sites!.querySelector('[data-slug="hub-main"]')).not.toBeNull())
    expect(within(sites!).getByRole('button', { name: /^Remove$/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Operating units' })).toHaveAttribute(
      'href',
      '/operational/operating-units',
    )
    expect(document.getElementById('section-locations')).toBeTruthy()
    expect(document.getElementById('section-contracts')).toBeTruthy()
    expect(document.getElementById('section-licenses')).toBeTruthy()
    expect(document.getElementById('section-equipment')).toBeTruthy()
  })

  it('renders practice detail dashboard sections', async () => {
    const user = userEvent.setup()
    mockPracticeSession()
    renderRoute(<PracticeDetailRoute />, {
      initialEntries: ['/operational/practices/hub'],
      path: '/operational/practices/:slug',
    })

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Hub Practice' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('link', { name: 'Practices' })).toHaveAttribute(
      'href',
      '/operational/practices',
    )
    expect(
      screen.getByText(/Licenses, contracts, notice windows, and equipment readiness/i),
    ).toBeInTheDocument()
    expect(document.getElementById('section-locations')).toBeTruthy()
    expect(document.getElementById('section-operating-units')).toBeTruthy()
    expect(document.getElementById('section-location-tags')).toBeTruthy()
    expect(document.getElementById('section-contracts')).toBeTruthy()
    expect(document.getElementById('section-licenses')).toBeTruthy()
    expect(document.getElementById('section-equipment')).toBeTruthy()
    expect(document.getElementById('section-documents')).toBeTruthy()
    expect(document.getElementById('section-profile')).toBeTruthy()

    expect(screen.queryByRole('button', { name: /Manage all/i })).not.toBeInTheDocument()

    const contracts = document.getElementById('section-contracts')
    expect(contracts).toBeTruthy()
    expect(
      within(contracts!).queryByRole('button', { name: /Add contract/i }),
    ).not.toBeInTheDocument()

    await user.click(within(contracts!).getByRole('button', { name: /Expand Contracts/i }))
    await waitFor(() => {
      expect(within(contracts!).getByRole('button', { name: /Add contract/i })).toBeInTheDocument()
    })
    expect(
      within(contracts!).getByRole('button', { name: /Collapse Contracts/i }),
    ).toBeInTheDocument()
  })

  it('renders self practice dashboard without Practices breadcrumb', async () => {
    mockPracticeSession({ orgSlug: 'hub' })
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [
            {
              orgId: 10,
              orgSlug: 'hub',
              name: 'Hub Practice',
              ehrSystem: null,
              ehrPracticeId: null,
              isSelf: true,
            },
          ],
          selfOrgId: 10,
          selfOrgSlug: 'hub',
          selfName: 'Hub Practice',
          canOwnNetworkScope: false,
          operationalScopeOrgCount: 1,
        }),
      ),
    )
    renderRoute(<PracticeDetailRoute />, {
      initialEntries: ['/operational/practices/hub'],
      path: '/operational/practices/:slug',
    })

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Hub Practice' })).toBeInTheDocument(),
    )
    expect(screen.queryByRole('link', { name: 'Practices' })).not.toBeInTheDocument()
    expect(document.getElementById('section-locations')).toBeTruthy()
    expect(document.getElementById('section-operating-units')).toBeTruthy()
    expect(document.getElementById('section-location-tags')).toBeTruthy()
    expect(document.getElementById('section-profile')).toBeTruthy()
  })

  it('renders locations list page and opens add location form', async () => {
    const user = userEvent.setup()
    mockPracticeSession()
    renderRoute(<LocationsRoute />, {
      initialEntries: ['/operational/locations'],
      path: '/operational/locations',
    })

    expect(screen.getByRole('heading', { name: /^Locations$/i })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Help: Locations and EHR clinics/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Physical locations for facilities, leases, licenses, and equipment/i),
    ).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('link', { name: 'Hub Main' })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Hub Main' })).toHaveAttribute(
      'href',
      '/operational/locations/hub-main',
    )
    expect(screen.getByText('Annual run-rate')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Add location/i }))
    expect(await screen.findByRole('heading', { name: /^Add location$/i })).toBeInTheDocument()
  })

  it('renders location detail dashboard sections', async () => {
    mockPracticeSession()
    renderRoute(<LocationDetailRoute />, {
      initialEntries: ['/operational/locations/hub-main'],
      path: '/operational/locations/:slug',
    })

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Hub Main' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('link', { name: 'Hub Practice (Suno 1333)' })).toHaveAttribute(
      'href',
      '/operational/practices/hub',
    )
    expect(screen.getByText(/Owned by/)).toBeInTheDocument()
    expect(screen.getByText('Facilities')).toBeInTheDocument()
    expect(screen.getByText('Contracts')).toBeInTheDocument()
    expect(screen.getByText('Licenses')).toBeInTheDocument()
    expect(screen.getByText('Equipment')).toBeInTheDocument()
    expect(screen.getByText('Documents')).toBeInTheDocument()
    expect(screen.getByText(/100 Main St/)).toBeInTheDocument()
  })
})
