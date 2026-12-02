import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { OpsLicenseResponse } from '@quiver/types'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

function license(
  partial: Pick<
    OpsLicenseResponse,
    'slug' | 'licenseNumber' | 'issuingAuthority' | 'expirationDate'
  >,
): OpsLicenseResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    licenseType: 'business_operating',
    licenseTypeUnknown: null,
    issuedDate: null,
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
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

const server = setupServer(
  http.get(`${testApiBase}/api/ops-licenses`, () =>
    HttpResponse.json([
      license({
        slug: 'tulsa',
        licenseNumber: 'TUL-1',
        issuingAuthority: 'City of Tulsa',
        expirationDate: '2026-12-01',
      }),
      license({
        slug: 'oktax',
        licenseNumber: 'OK-9',
        issuingAuthority: 'OK Tax Commission',
        expirationDate: '2026-03-01',
      }),
      license({
        slug: 'open',
        licenseNumber: 'NONE-1',
        issuingAuthority: null,
        expirationDate: null,
      }),
    ]),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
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

function bodyNumbers(): string[] {
  const table = screen.getByRole('table', { name: 'Licenses' })
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map(
      (row) => within(row).getByRole('cell', { name: /^(TUL-1|OK-9|NONE-1)$/ }).textContent ?? '',
    )
}

describe('OpsLicenseList columns', () => {
  it('shows issuing authority and expiration, soonest first, with a blank expiration last', async () => {
    const user = userEvent.setup()
    renderWithProviders(<OpsLicenseList />, {
      initialEntries: ['/licenses'],
      path: '/licenses',
    })

    expect(
      await screen.findByRole('button', { name: 'Sort Issuing authority ascending' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Type ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Expiration descending' })).toBeInTheDocument()
    expect(screen.getByText('OK Tax Commission')).toBeInTheDocument()
    expect(screen.getByText('City of Tulsa')).toBeInTheDocument()
    expect(bodyNumbers()).toEqual(['OK-9', 'TUL-1', 'NONE-1'])

    await user.click(screen.getByRole('button', { name: 'Sort Expiration descending' }))
    expect(bodyNumbers()).toEqual(['TUL-1', 'OK-9', 'NONE-1'])
  })
})
