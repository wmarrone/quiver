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

const postBodies: { email: string }[] = []
const postHeaders: Headers[] = []
let inviteDomains: { domain: string }[] = [{ domain: 'allowed.example' }]
let eligibleOrgs: {
  orgId: number
  orgSlug: string
  orgName: string
  isOwner: boolean
  isPrimaryForJit: boolean
}[] = [
  {
    orgId: 1,
    orgSlug: 'home',
    orgName: 'Home',
    isOwner: true,
    isPrimaryForJit: true,
  },
]

const server = setupServer(
  http.get(`${testApiBase}/api/users/invite-domains`, () =>
    HttpResponse.json({ domains: inviteDomains }),
  ),
  http.get(`${testApiBase}/api/users/invite-eligible-orgs`, () =>
    HttpResponse.json({ orgs: eligibleOrgs }),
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
  eligibleOrgs = [
    {
      orgId: 1,
      orgSlug: 'home',
      orgName: 'Home',
      isOwner: true,
      isPrimaryForJit: true,
    },
  ]
})
afterAll(() => server.close())

function renderForm(
  initialEntry: string,
  routePath: string,
  onOpenChange: (open: boolean) => void,
  props: {
    showPracticeRoles?: boolean
    isPracticeGroup?: boolean
    showNonclinicalGrants?: boolean
  } = {},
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
                  showPracticeRoles={props.showPracticeRoles ?? false}
                  isPracticeGroup={props.isPracticeGroup ?? false}
                  showNonclinicalGrants={props.showNonclinicalGrants}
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
    expect(postHeaders[0]?.get('X-Org-Context')).toBe('home')
  })

  it('maps 422 domain problem to inline local-part error', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    inviteDomains = [{ domain: 'evil-not-allowed.example' }]
    eligibleOrgs = [
      {
        orgId: 1,
        orgSlug: 'home',
        orgName: 'Home',
        isOwner: true,
        isPrimaryForJit: true,
      },
    ]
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
    eligibleOrgs = [
      {
        orgId: 8,
        orgSlug: 'acme-practice',
        orgName: 'Acme',
        isOwner: true,
        isPrimaryForJit: true,
      },
    ]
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
    eligibleOrgs = []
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
    expect(await screen.findByText(/Could not load email domains/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^retry$/i })).toBeInTheDocument()
    const email = await screen.findByLabelText(/^email$/i)
    expect(email).toHaveAttribute('type', 'email')
    await user.clear(email)
    await user.type(email, 'fallback@allowed.example')
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBodies[0]?.email).toBe('fallback@allowed.example')
  })

  it('defaults X-Org-Context to the Primary JIT org on a shared domain', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    eligibleOrgs = [
      {
        orgId: 2,
        orgSlug: 'sibling',
        orgName: 'Sibling',
        isOwner: false,
        isPrimaryForJit: false,
      },
      {
        orgId: 3,
        orgSlug: 'jit-home',
        orgName: 'JIT Home',
        isOwner: true,
        isPrimaryForJit: true,
      },
    ]
    renderForm('/admin/orgs/sibling/users', '/admin/orgs/:slug/users', onOpenChange)
    const localPart = await screen.findByPlaceholderText(/username/i)
    await user.type(localPart, 'new')
    expect(await screen.findByText(/^Home organization$/i)).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: /^add user$/i })).toBeEnabled())
    expect(screen.getByRole('combobox', { name: /home organization/i })).toHaveTextContent(
      /JIT Home \(Primary JIT\)/i,
    )
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postHeaders[0]?.get('X-Org-Context')).toBe('jit-home')
  })

  it('names the home organization when the only eligible org is not the one being browsed', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    eligibleOrgs = [
      {
        orgId: 3,
        orgSlug: 'acme-practice',
        orgName: 'Acme Practice',
        isOwner: true,
        isPrimaryForJit: true,
      },
    ]
    renderForm('/admin/orgs/platform/users', '/admin/orgs/:slug/users', onOpenChange)
    const localPart = await screen.findByPlaceholderText(/username/i)
    await user.type(localPart, 'new')

    expect(await screen.findByText(/^Acme Practice$/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postHeaders[0]?.get('X-Org-Context')).toBe('acme-practice')
  })

  it('does not submit when a configured domain has no eligible orgs', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    eligibleOrgs = []
    renderForm('/admin/orgs/acme-practice/users', '/admin/orgs/:slug/users', onOpenChange)
    const localPart = await screen.findByPlaceholderText(/username/i)
    await user.type(localPart, 'new')
    expect(await screen.findByText(/no eligible organizations/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^add user$/i })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    expect(postBodies).toHaveLength(0)
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('QVR-261-AC11: practice group shows Manager + Provider checkbox while preserving Entire practice group label', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json({ principal: null })),
      http.get(`${testApiBase}/api/operating-units`, () =>
        HttpResponse.json([
          {
            id: 1,
            slug: 'grp1',
            name: 'Group Region',
            kind: 'group',
            deactivatedAt: null,
          },
        ]),
      ),
    )
    renderForm('/users', '/users', onOpenChange, {
      showPracticeRoles: true,
      isPracticeGroup: true,
      showNonclinicalGrants: true,
    })

    const localPart = await screen.findByPlaceholderText(/username/i)
    expect(screen.getByLabelText(/^manager$/i)).toBeInTheDocument()
    expect(screen.queryByText(/practice manager/i)).not.toBeInTheDocument()
    expect(screen.getByText(/can be combined with manager\./i)).toBeInTheDocument()
    const providerCheckbox = screen.getByRole('checkbox', { name: /clinical provider/i })
    expect(providerCheckbox).toBeInTheDocument()
    expect(screen.getByText(/entire practice group/i)).toBeInTheDocument()
    expect(screen.queryByText(/^Entire practice$/)).not.toBeInTheDocument()

    await user.type(localPart, 'drgroup')
    await user.click(providerCheckbox)
    await user.click(screen.getByRole('button', { name: /^add user$/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBodies[0]).toMatchObject({
      email: 'drgroup@allowed.example',
      isAdmin: false,
      isProvider: true,
    })
  })

  it('RD261C2-1: plain practice shows Manager (never Practice manager) and keeps Entire practice label', async () => {
    const onOpenChange = vi.fn()
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json({ principal: null })),
      http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
    )
    renderForm('/users', '/users', onOpenChange, {
      showPracticeRoles: true,
      isPracticeGroup: false,
      showNonclinicalGrants: true,
    })

    await screen.findByPlaceholderText(/username/i)
    expect(screen.getByLabelText(/^manager$/i)).toBeInTheDocument()
    expect(screen.queryByText(/practice manager/i)).not.toBeInTheDocument()
    expect(screen.getByText(/can be combined with manager\./i)).toBeInTheDocument()
    expect(screen.getByText(/^Entire practice$/)).toBeInTheDocument()
  })
})
