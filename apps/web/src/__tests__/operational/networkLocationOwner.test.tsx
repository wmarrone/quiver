import { LocationForm } from '@/components/locations/LocationForm'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let postBody: unknown

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'u',
        email: 'u@example.com',
        firstName: 'T',
        lastName: 'U',
        orgId: 10,
        orgSlug: 'arrow-network',
        orgType: 3,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 3,
        homeIsAdmin: true,
        operationalScopeOrgCount: 1,
      },
      impersonation: null,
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
        orgId: 20,
        ownerOrgSlug: 'hub',
        ownerName: 'Hub Clinic',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        name: (postBody as { name: string }).name,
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
      },
      { status: 201 },
    )
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  postBody = undefined
})
afterAll(() => server.close())

function renderCreateForm() {
  const onOpenChange = vi.fn()
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/operational/locations']}>
          <Routes>
            <Route
              path="/operational/locations"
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
  return onOpenChange
}

describe('Network portfolio location owner', () => {
  it('with one portfolio practice shows that practice name and POSTs its slug (not the Network)', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [
            {
              orgId: 20,
              orgSlug: 'hub',
              name: 'Hub Clinic',
              ehrSystem: null,
              ehrPracticeId: null,
              isSelf: false,
            },
          ],
          selfOrgId: 10,
          selfOrgSlug: 'arrow-network',
          selfName: 'Arrow Network',
          canOwnNetworkScope: true,
          operationalScopeOrgCount: 1,
        }),
      ),
    )
    const user = userEvent.setup()
    const onOpenChange = renderCreateForm()

    await waitFor(() => {
      expect(screen.getByDisplayValue('Hub Clinic')).toBeInTheDocument()
    })
    expect(
      await screen.findByText('Operating unit (optional)', { exact: true }),
    ).toBeInTheDocument()
    // Network slug must never appear as the locked owner.
    expect(screen.queryByDisplayValue('Arrow Network')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText(/^name$/i), 'North site')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBody).toMatchObject({
      name: 'North site',
      ownerPracticeSlug: 'hub',
    })
    expect(postBody).not.toMatchObject({ ownerPracticeSlug: 'arrow-network' })
  })

  it('with multiple practices keeps the owner picker visible and blocks create without a practice', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [
            {
              orgId: 20,
              orgSlug: 'hub',
              name: 'Hub Clinic',
              ehrSystem: null,
              ehrPracticeId: null,
              isSelf: false,
            },
            {
              orgId: 21,
              orgSlug: 'spoke',
              name: 'Spoke Clinic',
              ehrSystem: null,
              ehrPracticeId: null,
              isSelf: false,
            },
          ],
          selfOrgId: 10,
          selfOrgSlug: 'arrow-network',
          selfName: 'Arrow Network',
          canOwnNetworkScope: true,
          operationalScopeOrgCount: 2,
        }),
      ),
    )
    const user = userEvent.setup()
    const onOpenChange = renderCreateForm()

    await waitFor(() => {
      expect(screen.getByLabelText(/^practice$/i)).toBeInTheDocument()
    })
    await user.type(screen.getByLabelText(/^name$/i), 'Orphan site')
    await user.click(screen.getByRole('button', { name: /create location/i }))

    await waitFor(() => {
      expect(onOpenChange).not.toHaveBeenCalled()
    })
    expect(postBody).toBeUndefined()
    // Picker stays visible (required select), not hidden for multi-practice portfolios.
    expect(screen.getByLabelText(/^practice$/i)).toBeInTheDocument()
    expect(screen.getAllByText(/select owner/i).length).toBeGreaterThan(0)
  })

  it('with zero practices shows empty copy and does not render the create form', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [],
          selfOrgId: 10,
          selfOrgSlug: 'arrow-network',
          selfName: 'Arrow Network',
          canOwnNetworkScope: true,
          operationalScopeOrgCount: 0,
        }),
      ),
    )
    renderCreateForm()

    await waitFor(() => {
      expect(screen.getByText(/no practices in your portfolio/i)).toBeInTheDocument()
    })
    expect(screen.queryByLabelText(/^name$/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /create location/i })).not.toBeInTheDocument()
  })
})
