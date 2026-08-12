import { AddUserForm } from '@/components/users/AddUserForm'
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

const loc: LocationResponse = {
  id: 10,
  slug: 'hq',
  orgId: 1,
  ownerOrgSlug: 'org',
  ownerName: 'Test Org',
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

const postBodies: { email: string }[] = []
const postHeaders: Headers[] = []
let inviteDomains: { domain: string }[] = [{ domain: 'allowed.example' }]

const server = setupServer(
  http.get(`${testApiBase}/api/users/invite-domains`, () =>
    HttpResponse.json({ domains: inviteDomains }),
  ),
  http.get(`${testApiBase}/api/users/invite-eligible-orgs`, () =>
    HttpResponse.json({ orgs: [] }),
  ),
  http.post(`${testApiBase}/api/users`, async ({ request }) => {
    postHeaders.push(request.headers)
    const body = (await request.json()) as { email: string }
    postBodies.push(body)
    if (body.email.includes('evil')) {
      return HttpResponse.json(
        {
          type: '/problems/domain-not-allowed',
          title: 'Domain not allowed',
          status: 422,
          detail: 'No auth domain',
        },
        { status: 422, headers: { 'content-type': 'application/problem+json' } },
      )
    }
    return HttpResponse.json(
      {
        id: 99,
        slug: 'new',
        email: body.email,
        firstName: '',
        lastName: '',
        orgId: 1,
        isAdmin: false,
        cognitoSub: null,
        deactivatedAt: null,
        createdAt: '2025-01-01T00:00:00.000Z',
        updatedAt: '2025-01-01T00:00:00.000Z',
        locationIds: [],
      },
      { status: 201 },
    )
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  postHeaders.length = 0
  postBodies.length = 0
  inviteDomains = [{ domain: 'allowed.example' }]
})
afterAll(() => server.close())

function renderForm(
  initialEntry: string,
  routePath: string,
  onOpenChange: (open: boolean) => void,
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route
              path={routePath}
              element={
                <AddUserForm
                  open
                  onOpenChange={onOpenChange}
                  locationOptions={[loc]}
                  showPracticeProvider={false}
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('AddUserForm', () => {
  it('composes local-part + domain and closes on 201', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderForm('/users', '/users', onOpenChange)
    const localPart = await screen.findByPlaceholderText(/username/i)
    await user.type(localPart, 'new')
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBodies[0]?.email).toBe('new@allowed.example')
    expect(postHeaders[0]?.get('X-Org-Context')).toBeNull()
  })

  it('maps 422 domain problem to inline local-part error', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    inviteDomains = [{ domain: 'evil-not-allowed.example' }]
    renderForm('/users', '/users', onOpenChange)
    const localPart = await screen.findByPlaceholderText(/username/i)
    await user.type(localPart, 'x')
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() =>
      expect(
        screen.getByText(/This email's domain is not configured for this organization/i),
      ).toBeInTheDocument(),
    )
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('sends X-Org-Context when mounted under platform org users route', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    renderForm('/admin/orgs/acme-practice/users', '/admin/orgs/:slug/users', onOpenChange)
    const localPart = await screen.findByPlaceholderText(/username/i)
    await user.type(localPart, 'new')
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBodies[0]?.email).toBe('new@allowed.example')
    expect(postHeaders[0]?.get('X-Org-Context')).toBe('acme-practice')
  })

  it('falls back to full email when org has no invite domains', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    inviteDomains = []
    renderForm('/users', '/users', onOpenChange)
    const email = await screen.findByLabelText(/^email$/i)
    await waitFor(() => expect(email).toHaveAttribute('type', 'email'))
    await user.clear(email)
    await user.type(email, 'plat@no-auth-domain-here.example')
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBodies[0]?.email).toBe('plat@no-auth-domain-here.example')
  })

  it('falls back to full email with retry when invite-domains fails', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    server.use(
      http.get(`${testApiBase}/api/users/invite-domains`, () =>
        HttpResponse.json({ title: 'error' }, { status: 500 }),
      ),
    )
    renderForm('/users', '/users', onOpenChange)
    expect(
      await screen.findByText(/Could not load email domains/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^retry$/i })).toBeInTheDocument()
    const email = await screen.findByLabelText(/^email$/i)
    expect(email).toHaveAttribute('type', 'email')
    await user.clear(email)
    await user.type(email, 'fallback@allowed.example')
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBodies[0]?.email).toBe('fallback@allowed.example')
  })
})
