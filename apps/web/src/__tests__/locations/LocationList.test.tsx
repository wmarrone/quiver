import { LocationList } from '@/components/locations/LocationList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { LocationResponse } from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const active: LocationResponse = {
  id: 1,
  slug: 'a',
  orgId: 1,
  ownerOrgSlug: 'org',
  ownerName: 'Test Org',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  name: 'Main',
  type: 'physical',
  addressLine1: null,
  addressLine2: null,
  city: null,
  state: null,
  postalCode: null,
  country: 'US',
  phone: null,
  phoneExt: null,
  phoneType: null,
  email: null,
  clinicType: 'primary',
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

const old: LocationResponse = {
  ...active,
  id: 2,
  slug: 'b',
  name: 'Closed site',
  deactivatedAt: '2025-02-01T00:00:00.000Z',
}

const virtualLoc: LocationResponse = {
  ...active,
  id: 3,
  slug: 'v',
  name: 'Telehealth',
  type: 'virtual',
}

const requests: string[] = []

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
        orgSlug: 'org',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 1,
        homeOrgType: 2,
        homeIsAdmin: true,
        operationalScopeOrgCount: 1,
      },
      impersonation: null,
    }),
  ),
  http.get(`${testApiBase}/api/locations`, ({ request }) => {
    requests.push(request.url)
    const url = new URL(request.url)
    const includeDeactivated = url.searchParams.get('includeDeactivated') === 'true'
    const type = url.searchParams.get('type')
    let rows: LocationResponse[] = [active, virtualLoc, old]
    if (!includeDeactivated) {
      rows = rows.filter((l) => l.deactivatedAt == null)
    }
    if (type === 'physical') {
      rows = rows.filter((l) => l.type === 'physical')
    }
    if (type === 'virtual') {
      rows = rows.filter((l) => l.type === 'virtual')
    }
    return HttpResponse.json(rows)
  }),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/me/feature-access`, () => HttpResponse.json({ features: [] })),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  requests.length = 0
})
afterAll(() => server.close())

describe('LocationList', () => {
  it('filters by type via API', async () => {
    const user = userEvent.setup()
    renderWithProviders(<LocationList />, { path: '/locations', initialEntries: ['/locations'] })
    await waitFor(() => expect(screen.getByText('Main')).toBeInTheDocument())
    expect(screen.getByText('Telehealth')).toBeInTheDocument()
    const [typeSelect] = screen.getAllByRole('combobox')
    await user.click(typeSelect)
    await user.click(await screen.findByRole('option', { name: /^physical$/i }))
    await waitFor(() => expect(requests.some((u) => u.includes('type=physical'))).toBe(true))
    expect(screen.getByText('Main')).toBeInTheDocument()
    expect(screen.queryByText('Telehealth')).not.toBeInTheDocument()
  })

  it('loads deactivated when toggle is on', async () => {
    const user = userEvent.setup()
    renderWithProviders(<LocationList />, { path: '/locations', initialEntries: ['/locations'] })
    await waitFor(() => expect(screen.getByText('Main')).toBeInTheDocument())
    expect(screen.queryByText('Closed site')).not.toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: /load deactivated/i }))
    await waitFor(() => expect(screen.getByText('Closed site')).toBeInTheDocument())
    expect(requests.some((u) => u.includes('includeDeactivated=true'))).toBe(true)
  })

  it('default props have no attach, set-primary, or merge controls', async () => {
    renderWithProviders(<LocationList />, { path: '/locations', initialEntries: ['/locations'] })
    await waitFor(() => expect(screen.getByText('Main')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /attach ehr/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^merge$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /set primary/i })).not.toBeInTheDocument()
  })
})
