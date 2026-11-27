import { EditUserDialog } from '@/components/users/EditUserDialog'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { LocationResponse, UserResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const loc: LocationResponse = {
  id: 10,
  slug: 'hq',
  orgId: 1,
  ownerOrgSlug: 'org',
  ownerName: 'Test Org',
  ownerEhrSystem: null,
  ownerEhrPracticeId: null,
  name: 'HQ',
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

const userRow: UserResponse = {
  id: 5,
  slug: 'u5',
  email: 'pat@clinic.example',
  firstName: 'Pat',
  lastName: 'User',
  orgId: 1,
  isAdmin: false,
  isProvider: false,
  cognitoSub: 'sub-1',
  provisioningStatus: 'active',
  ehrUserSlug: null,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  locationIds: [],
  nonclinicalScope: 'none',
  operatingUnitSlugs: [],
}

let patchBody: unknown

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'admin',
        email: 'a@clinic.example',
        firstName: 'A',
        lastName: 'Dmin',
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
        nonclinicalScopeKind: 'unrestricted',
        operatingUnitSlugs: [],
      },
      impersonation: null,
    }),
  ),
  http.patch(`${testApiBase}/api/users/u5`, async ({ request }) => {
    patchBody = await request.json()
    return HttpResponse.json({ ...userRow, isAdmin: true, locationIds: [10] })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  patchBody = undefined
})
afterAll(() => server.close())

describe('EditUserDialog', () => {
  it('disables email and updates is_admin and locations', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/users']}>
            <Routes>
              <Route
                path="/users"
                element={
                  <EditUserDialog
                    user={userRow}
                    open
                    onOpenChange={onOpenChange}
                    locationOptions={[loc]}
                    showPracticeRoles={false}
                  />
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )
    const emailInput = screen.getByLabelText(/email/i)
    expect(emailInput).toBeDisabled()
    expect(emailInput).toHaveValue('pat@clinic.example')
    await user.click(screen.getByRole('checkbox', { name: /organization admin/i }))
    await user.click(screen.getByRole('checkbox', { name: /hq/i }))
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(patchBody).toEqual({
      isAdmin: true,
      isProvider: false,
      locationIds: [10],
      nonclinicalScope: 'none',
      operatingUnitSlugs: [],
    })
  })

  it('QVR-261-AC11: practice group shows Manager + Provider checkbox while keeping Entire practice group label', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    server.use(
      http.get(`${testApiBase}/api/me/session`, () => HttpResponse.json({}, { status: 401 })),
      http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
    )
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/users']}>
            <Routes>
              <Route
                path="/users"
                element={
                  <EditUserDialog
                    user={userRow}
                    open
                    onOpenChange={onOpenChange}
                    locationOptions={[loc]}
                    showPracticeRoles
                    isPracticeGroup
                    showNonclinicalGrants
                  />
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    expect(screen.getByLabelText(/^manager$/i)).toBeInTheDocument()
    expect(screen.queryByText(/practice manager/i)).not.toBeInTheDocument()
    const providerCheckbox = screen.getByRole('checkbox', { name: /quiver access: provider/i })
    expect(providerCheckbox).toBeInTheDocument()
    expect(screen.getByText(/entire practice group/i)).toBeInTheDocument()
    expect(screen.queryByText(/^Entire practice$/)).not.toBeInTheDocument()

    await user.click(providerCheckbox)
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(patchBody).toEqual({
      isAdmin: false,
      isProvider: true,
      locationIds: [],
      nonclinicalScope: 'none',
      operatingUnitSlugs: [],
    })
  })

  it('RD261C2-1: plain practice shows Manager (never Practice manager) and keeps Entire practice label', async () => {
    const onOpenChange = vi.fn()
    server.use(
      http.get(`${testApiBase}/api/me/session`, () => HttpResponse.json({}, { status: 401 })),
      http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
    )
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/users']}>
            <Routes>
              <Route
                path="/users"
                element={
                  <EditUserDialog
                    user={userRow}
                    open
                    onOpenChange={onOpenChange}
                    locationOptions={[loc]}
                    showPracticeRoles
                    isPracticeGroup={false}
                    showNonclinicalGrants
                  />
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    expect(screen.getByLabelText(/^manager$/i)).toBeInTheDocument()
    expect(screen.queryByText(/practice manager/i)).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: /quiver access: provider/i })).toBeInTheDocument()
    expect(screen.getByText(/^Entire practice$/)).toBeInTheDocument()
  })
})
