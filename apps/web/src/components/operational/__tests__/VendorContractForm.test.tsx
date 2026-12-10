import { VendorContractForm } from '@/components/operational/VendorContractForm'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import {
  ORG_TYPE_BY_KEY,
  type AssignableMasterDataResponse,
  type VendorContractResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const networkType = ORG_TYPE_BY_KEY.get('network')!.code

const ownerLists: Record<string, AssignableMasterDataResponse> = {
  'kid-a': {
    ownerOrgSlug: 'kid-a',
    ownerName: 'Kid A Practice',
    vendors: [{ slug: 'v-a', name: 'Kid A Lease Co' }],
    contacts: [{ slug: 'c-a', displayName: 'Ava Kid', title: null }],
    canCreateInline: false,
  },
  'kid-b': {
    ownerOrgSlug: 'kid-b',
    ownerName: 'Kid B Practice',
    vendors: [{ slug: 'v-b', name: 'Kid B Lease Co' }],
    contacts: [],
    canCreateInline: false,
  },
}

let pickerSearches: string[] = []
let patches: Record<string, unknown>[] = []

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
        orgSlug: 'net',
        orgType: networkType,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 1,
        homeOrgType: networkType,
        homeIsAdmin: true,
        operationalScopeOrgCount: 2,
        isPracticeGroup: false,
      },
      impersonation: null,
    }),
  ),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        {
          orgId: 2,
          orgSlug: 'kid-a',
          name: 'Kid A Practice',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: false,
        },
        {
          orgId: 3,
          orgSlug: 'kid-b',
          name: 'Kid B Practice',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: false,
        },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'net',
      selfName: 'Network',
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 2,
    }),
  ),
  http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, ({ request }) => {
    const search = new URL(request.url).searchParams
    pickerSearches.push(search.toString())
    const list = ownerLists[search.get('ownerPracticeSlug') ?? '']
    return list == null
      ? HttpResponse.json({ title: 'Not found', status: 404 }, { status: 404 })
      : HttpResponse.json(list)
  }),
  http.patch(`${testApiBase}/api/vendor-contracts/:slug`, async ({ request }) => {
    const body = (await request.json()) as Record<string, unknown>
    patches.push(body)
    return HttpResponse.json(contract())
  }),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  pickerSearches = []
  patches = []
})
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
    orgId: 2,
    ownerOrgSlug: 'kid-a',
    ownerName: 'Kid A Practice',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: 'v-a',
    vendorName: 'Kid A Lease Co',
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

describe('VendorContractForm owner lists', () => {
  it('QVR-178-WEB-03 offers the owning child practice vendors', async () => {
    const user = userEvent.setup()
    renderOpen(<VendorContractForm open onOpenChange={() => {}} contract={contract()} />)

    const vendor = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(vendor).toHaveValue('Kid A Lease Co'))
    await user.click(vendor)
    expect(await screen.findByRole('option', { name: 'Kid A Lease Co' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Kid B Lease Co' })).not.toBeInTheDocument()
    expect(pickerSearches).toContain('ownerPracticeSlug=kid-a')
  })

  it('QVR-178-WEB-03 asks for the owning practice list on a location-scoped contract', async () => {
    renderOpen(
      <VendorContractForm
        open
        onOpenChange={() => {}}
        contract={contract({ scope: 'location', locationSlug: 'loc-a' })}
      />,
    )
    await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(pickerSearches).toContain('ownerPracticeSlug=kid-a'))
  })

  it('QVR-178-WEB-04 saves unchanged deactivated vendor and contact slugs without an error', async () => {
    const user = userEvent.setup()
    renderOpen(
      <VendorContractForm
        open
        onOpenChange={() => {}}
        contract={contract({
          vendorSlug: 'v-dead',
          vendorName: 'Old Lease Co',
          vendorDeactivated: true,
          contactSlug: 'c-dead',
          contactName: 'Old Contact',
          contactDeactivated: true,
        })}
      />,
    )
    const vendor = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(vendor).toHaveValue('Old Lease Co (deactivated)'))
    await waitFor(() => expect(pickerSearches.length).toBeGreaterThan(0))

    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'Renewal call booked')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({
      vendorSlug: 'v-dead',
      contactSlug: 'c-dead',
      notes: 'Renewal call booked',
    })
    expect(screen.queryByText('Choose a vendor for this practice')).not.toBeInTheDocument()
    expect(screen.queryByText('Choose a contact for this practice')).not.toBeInTheDocument()
  })

  it('QVR-178-WEB-04 flags a vendor and contact the new owner cannot use and does not save', async () => {
    const user = userEvent.setup()
    renderOpen(
      <VendorContractForm
        open
        onOpenChange={() => {}}
        contract={contract({ contactSlug: 'c-a', contactName: 'Ava Kid' })}
      />,
    )
    await screen.findByPlaceholderText('Select vendor')

    await user.click(await screen.findByRole('combobox', { name: 'Owner' }))
    await user.click(await screen.findByRole('option', { name: 'Kid B Practice' }))

    expect(await screen.findByText('Choose a vendor for this practice')).toBeInTheDocument()
    expect(screen.getByText('Choose a contact for this practice')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(patches).toHaveLength(0)
  })

  it('QVR-178-WEB-06 still saves an unchanged vendor when the picker route is missing', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () => {
        pickerSearches.push('missing')
        return HttpResponse.json({ title: 'Not found', status: 404 }, { status: 404 })
      }),
    )
    const user = userEvent.setup()
    renderOpen(<VendorContractForm open onOpenChange={() => {}} contract={contract()} />)
    const vendor = await screen.findByPlaceholderText('Select vendor')
    await waitFor(() => expect(pickerSearches).toContain('missing'))
    await waitFor(() => expect(vendor).toHaveValue('Kid A Lease Co'))

    await user.type(screen.getByRole('textbox', { name: 'Notes' }), 'Old API still saves')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({ vendorSlug: 'v-a', notes: 'Old API still saves' })
  })
})
