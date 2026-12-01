import { OpsLicenseForm } from '@/components/operational/OpsLicenseForm'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { AssignableMasterDataResponse, OpsLicenseResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const kidContacts: AssignableMasterDataResponse = {
  ownerOrgSlug: 'kid-a',
  ownerName: 'Kid A Practice',
  vendors: [],
  contacts: [{ slug: 'c-a', displayName: 'Ava Kid', title: 'Office manager' }],
  canCreateInline: false,
}

let pickerSearches: string[] = []

const server = setupServer(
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
    pickerSearches.push(new URL(request.url).search)
    return HttpResponse.json(kidContacts)
  }),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  pickerSearches = []
})
afterAll(() => server.close())

const license: OpsLicenseResponse = {
  id: 1,
  slug: 'l1',
  orgId: 2,
  ownerOrgSlug: 'kid-a',
  ownerName: 'Kid A Practice',
  scope: 'location',
  locationSlug: 'loc-a',
  licenseType: 'business_operating',
  licenseTypeUnknown: null,
  issuingAuthority: null,
  licenseNumber: 'LIC-1',
  issuedDate: null,
  expirationDate: null,
  renewalDate: null,
  status: null,
  contactSlug: 'c-dead',
  contactName: 'Old Contact',
  contactTitle: null,
  contactDeactivated: true,
  portalUrl: null,
  notes: null,
  appliesToLocationSlugs: [],
  appliesToPracticeSlugs: [],
  deactivatedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
}

describe('OpsLicenseForm owner list', () => {
  it('QVR-178-WEB-07 asks for the owning practice contacts and keeps the current label', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <OpsLicenseForm open onOpenChange={() => {}} license={license} />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    const input = await screen.findByDisplayValue('Old Contact (deactivated)')
    await waitFor(() => expect(pickerSearches).toContain('?ownerPracticeSlug=kid-a'))
    await user.click(input)
    expect(
      await screen.findByRole('option', { name: 'Ava Kid — Office manager' }),
    ).toBeInTheDocument()
  })
})
