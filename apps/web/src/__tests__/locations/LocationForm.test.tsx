import { LocationForm } from '@/components/locations/LocationForm'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { LocationResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let postBody: unknown
let patchBody: unknown

const existing: LocationResponse = {
  id: 4,
  slug: 'branch',
  orgId: 1,
  ownerOrgSlug: 'org',
  ownerName: 'Test Org',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  name: 'Branch',
  type: 'physical',
  addressLine1: '1 Main',
  addressLine2: null,
  city: 'Austin',
  state: 'TX',
  postalCode: '78701',
  country: 'US',
  phone: null,
  phoneExt: null,
  phoneType: null,
  email: null,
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
}

const server = setupServer(
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        { orgId: 1, orgSlug: 'org', name: 'Test Org', ehrSystem: null, ehrPracticeId: null, isSelf: true },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'org',
      selfName: 'Test Org',
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    }),
  ),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.post(`${testApiBase}/api/locations`, async ({ request }) => {
    postBody = await request.json()
    return HttpResponse.json(
      {
        id: 9,
        slug: 'new-loc',
        orgId: 1,
        ownerOrgSlug: 'org',
        ownerName: 'Test Org',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: (postBody as { name: string }).name,
        type: (postBody as { type: string }).type,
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
      { status: 201 },
    )
  }),
  http.patch(`${testApiBase}/api/locations/branch`, async ({ request }) => {
    patchBody = await request.json()
    return HttpResponse.json({ ...existing, name: (patchBody as { name: string }).name })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  postBody = undefined
  patchBody = undefined
})
afterAll(() => server.close())

describe('LocationForm', () => {
  it('creates a physical location', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/locations']}>
            <Routes>
              <Route
                path="/locations"
                element={<LocationForm open onOpenChange={onOpenChange} location={null} />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )
    await user.type(screen.getByLabelText(/name/i), 'North clinic')
    await user.click(screen.getByRole('radio', { name: /^physical$/i }))
    await user.click(screen.getByRole('button', { name: /create location/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBody).toMatchObject({
      name: 'North clinic',
      type: 'physical',
      ownerPracticeSlug: 'org',
    })
  })

  it('edits name on existing location', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/locations']}>
            <Routes>
              <Route
                path="/locations"
                element={<LocationForm open onOpenChange={onOpenChange} location={existing} />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )
    const name = screen.getByLabelText(/name/i)
    await user.clear(name)
    await user.type(name, 'Branch updated')
    await user.click(screen.getByRole('radio', { name: /^virtual$/i }))
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(patchBody).toMatchObject({ name: 'Branch updated', type: 'virtual' })
  })

  it('facilities variant hides scheduling fields and omits them on create', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/operational/facilities/locations']}>
            <Routes>
              <Route
                path="/operational/facilities/locations"
                element={
                  <LocationForm
                    open
                    onOpenChange={onOpenChange}
                    location={null}
                    variant="facilities"
                  />
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )
    expect(screen.queryByLabelText(/opened on/i)).toBeNull()
    expect(screen.queryByText(/hours of operation/i)).toBeNull()
    expect(screen.queryByText(/^time zone$/i)).toBeNull()
    await user.type(screen.getByLabelText(/name/i), 'Hub site')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBody).toMatchObject({
      name: 'Hub site',
      type: 'physical',
      ownerPracticeSlug: 'org',
    })
    expect(postBody).not.toHaveProperty('hours')
    expect(postBody).not.toHaveProperty('openedOn')
    expect(postBody).not.toHaveProperty('timeZone')
  })
})
