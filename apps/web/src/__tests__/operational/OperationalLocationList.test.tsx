import { OperationalLocationList } from '@/components/operational/OperationalLocationList'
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
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        { orgSlug: 'hub', name: 'Hub', orgType: 2 },
        { orgSlug: 'spoke', name: 'Spoke', orgType: 2 },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'net',
      selfName: 'Network',
      canOwnNetworkScope: true,
      operationalScopeOrgCount: 2,
    }),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([hubSite])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendor-contracts`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'lease-1',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        scope: 'location',
        locationSlug: 'hub-main',
        vendorSlug: 'v1',
        contractType: 'lease',
        insuranceType: null,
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
      },
    ]),
  ),
  http.get(`${testApiBase}/api/ops-licenses`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'lic-1',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        scope: 'practice',
        locationSlug: null,
        licenseType: 'business',
        issuingAuthority: null,
        licenseNumber: 'X',
        issuedDate: null,
        expirationDate: null,
        renewalDate: null,
        status: null,
        contactSlug: null,
        portalUrl: null,
        notes: null,
        appliesToLocationSlugs: ['hub-main'],
        appliesToPracticeSlugs: [],
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]),
  ),
  http.get(`${testApiBase}/api/equipment`, () =>
    HttpResponse.json([
      {
        id: 1,
        slug: 'eq-1',
        orgId: 10,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        category: 'audiology',
        equipmentType: 'audiometer',
        make: null,
        model: null,
        serialNumber: null,
        purchaseCostCents: null,
        currentValueCents: null,
        purchaseDate: null,
        warrantyExpiration: null,
        condition: null,
        isSpare: false,
        notes: null,
        calibrationDate: null,
        calibrationDueDate: null,
        assignedToUserSlug: null,
        locationSlugs: ['hub-main'],
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
      },
    ]),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('OperationalLocationList', () => {
  it('lists portfolio sites with facilities rollups and no practice-admin cross-links', async () => {
    renderWithProviders(<OperationalLocationList />, {
      initialEntries: ['/operational/locations'],
      path: '/operational/locations',
    })

    await waitFor(() => expect(screen.getByText('Hub Main')).toBeInTheDocument())
    expect(screen.getByText('Hub')).toBeInTheDocument()
    expect(screen.getByText('1 Main')).toBeInTheDocument()
    expect(screen.getByText('Austin')).toBeInTheDocument()
    expect(screen.getByText('TX')).toBeInTheDocument()
    expect(screen.getByText('78701')).toBeInTheDocument()
    expect(screen.getByText('+15125551212 x10')).toBeInTheDocument()
    expect(screen.getByText('front@hub.example')).toBeInTheDocument()
    expect(screen.getByText('2,400')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Hub Main' })).toHaveAttribute(
      'href',
      '/operational/locations/hub-main',
    )
    expect(screen.getByRole('button', { name: 'Sort Address ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort City ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort State ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Zip ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Phone ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Email ascending' })).toBeInTheDocument()

    await waitFor(() => {
      const row = screen.getByText('Hub Main').closest('tr')
      expect(row).toBeTruthy()
      expect(row!.textContent).toMatch(/1/)
    })

    expect(screen.queryByRole('link', { name: /provider hours/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /appointment types/i })).toBeNull()
    expect(screen.getByRole('button', { name: /add location/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /download csv/i })).toBeInTheDocument()
  })

  it('hides Download CSV when the parent toolbar owns actions', async () => {
    renderWithProviders(<OperationalLocationList hideAddButton />, {
      initialEntries: ['/operational/locations'],
      path: '/operational/locations',
    })

    await waitFor(() => expect(screen.getByText('Hub Main')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /add location/i })).toBeNull()
    expect(screen.queryByRole('button', { name: /download csv/i })).toBeNull()
  })
})
