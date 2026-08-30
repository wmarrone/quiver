import { OperationalPracticesList } from '@/components/operational/OperationalPracticesList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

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
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        { orgId: 10, orgSlug: 'hub', name: 'Hub', ehrSystem: 1, ehrPracticeId: '1333', isSelf: false },
        { orgId: 11, orgSlug: 'spoke', name: 'Spoke', ehrSystem: null, ehrPracticeId: null, isSelf: false },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'net',
      selfName: 'Network',
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 2,
    }),
  ),
  http.get(`${testApiBase}/api/locations`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'hub-main',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: 'Hub Main',
        type: 'physical',
        addressLine1: null,
        addressLine2: null,
        city: 'Austin',
        state: 'TX',
        postalCode: null,
        country: 'US',
        phone: null,
        clinicType: null,
        fax: null,
        website: null,
        taxId: null,
        squareFootage: null,
        treatmentRoomCount: null,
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
      },
    ]),
  ),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('OperationalPracticesList', () => {
  it('renders portfolio KPI strip and practice summary cards', async () => {
    renderWithProviders(<OperationalPracticesList />, {
      initialEntries: ['/operational/practices'],
      path: '/operational/practices',
    })

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Hub (Suno 1333)' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('link', { name: 'Spoke' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hub (Suno 1333)' })).toHaveAttribute(
      'href',
      '/operational/practices/hub',
    )
    expect(screen.getByText('Annual run-rate')).toBeInTheDocument()
    expect(screen.getByText('Equipment value')).toBeInTheDocument()
    expect(screen.getAllByText('Open practice').length).toBeGreaterThanOrEqual(2)
  })
})
