import { OperationalLocationsDashboard } from '@/components/operational/OperationalLocationsDashboard'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { LocationResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const hubSite: LocationResponse = {
  id: 1,
  slug: 'hub-main',
  orgId: 10,
  ownerOrgSlug: 'hub',
  ownerName: 'Hub',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  name: 'Hub Main',
  type: 'physical',
  addressLine1: '1 Main',
  addressLine2: null,
  city: 'Austin',
  state: 'TX',
  postalCode: '78701',
  country: 'US',
  phone: '+15125551212',
  phoneExt: '10',
  phoneType: 'work',
  email: 'front@hub.example',
  clinicType: 'primary',
  fax: null,
  website: null,
  taxId: null,
  squareFootage: 2400,
  treatmentRoomCount: 4,
  internalCode: null,
  timeZone: null,
  tenure: 'leased',
  hasMortgage: null,
  occupiedSince: null,
  operatingSchedule: null,
  operationalStatus: 'active',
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
        orgType: 1,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 1,
        homeOrgType: 1,
        homeIsAdmin: true,
        operationalScopeOrgCount: 2,
      },
      impersonation: null,
    }),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([hubSite])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [{ orgSlug: 'hub', name: 'Hub', orgType: 2 }],
      selfOrgId: 1,
      selfOrgSlug: 'net',
      selfName: 'Network',
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 2,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('OperationalLocationsDashboard', () => {
  it('exposes Download CSV next to Import in cards view', async () => {
    renderWithProviders(<OperationalLocationsDashboard />, {
      initialEntries: ['/operational/locations'],
      path: '/operational/locations',
    })

    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: 'Hub Main' }).length).toBeGreaterThan(0),
    )
    expect(screen.getByRole('button', { name: /download csv/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /import/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /add location/i })).toBeInTheDocument()
  })
})
