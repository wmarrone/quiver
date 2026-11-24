import { LocationForm, mortgageChecked } from '@/components/locations/LocationForm'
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
  http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody())),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        {
          orgId: 1,
          orgSlug: 'org',
          name: 'Test Org',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: true,
        },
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

describe('mortgageChecked', () => {
  it('treats a stored 1 as checked and leaves null unchecked', () => {
    expect(mortgageChecked(1)).toBe(true)
    expect(mortgageChecked(true)).toBe(true)
    expect(mortgageChecked(0)).toBe(false)
    expect(mortgageChecked(null)).toBe(false)
  })
})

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
    expect(
      await screen.findByText('Operating unit (optional)', { exact: true }),
    ).toBeInTheDocument()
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
    const unitLabel = await screen.findByText('Operating unit (optional)', { exact: true })
    expect(screen.getAllByText('Operating unit (optional)', { exact: true })).toHaveLength(1)
    expect(name.compareDocumentPosition(unitLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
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
    expect(
      await screen.findByText('Operating unit (optional)', { exact: true }),
    ).toBeInTheDocument()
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

  it('requires a granted leaf unit for a unit-scoped caller (QVR-113-AC3b)', async () => {
    const user = userEvent.setup()
    server.use(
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
            nonclinicalScopeKind: 'units',
          },
          impersonation: null,
        }),
      ),
      http.get(`${testApiBase}/api/operating-units`, () =>
        HttpResponse.json([
          unitRow({ slug: 'north', name: 'North Ridge', ownerOrgSlug: 'org', kind: 'leaf' }),
          unitRow({ slug: 'brand', name: 'Brand Group', ownerOrgSlug: 'org', kind: 'group' }),
          unitRow({ slug: 'other', name: 'Other Leaf', ownerOrgSlug: 'other-org', kind: 'leaf' }),
        ]),
      ),
    )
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
    expect(await screen.findByText('Operating unit', { exact: true })).toBeInTheDocument()
    expect(screen.queryByText('Operating unit (optional)', { exact: true })).toBeNull()
    await user.click(screen.getByLabelText('Operating unit', { exact: true }))
    expect(await screen.findByRole('option', { name: 'North Ridge' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Unassigned' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Brand Group' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Other Leaf' })).toBeNull()
    await user.keyboard('{Escape}')
    await user.type(screen.getByLabelText(/^name$/i), 'North clinic')
    expect(screen.getByText('Choose one of your operating units.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /create location/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Choose one of your operating units.')
    expect(postBody).toBeUndefined()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('offers an optional operating unit below the name (QVR-113-AC3a)', async () => {
    const user = userEvent.setup()
    renderLocationForm()
    const unitLabel = await screen.findByText('Operating unit (optional)', { exact: true })
    const name = screen.getByLabelText(/^name$/i)
    expect(name.compareDocumentPosition(unitLabel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await user.click(screen.getByLabelText('Operating unit (optional)', { exact: true }))
    expect(await screen.findByRole('option', { name: 'Unassigned' })).toBeInTheDocument()
  })

  it('blocks a unit-scoped submit when no leaf unit is granted (QVR-113-AC3c)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody('units'))),
      http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
    )
    renderLocationForm()
    const helper = await screen.findByText(
      'No operating units are available for you in this practice. A practice administrator can grant you access to one.',
    )
    expect(helper.textContent ?? '').not.toMatch(/create/i)
    await user.type(screen.getByLabelText(/^name$/i), 'Solo clinic')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    expect(postBody).toBeUndefined()
  })

  it('keeps the field optional when nonclinical scope is none', async () => {
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody('none'))),
    )
    renderLocationForm()
    expect(
      await screen.findByText('Operating unit (optional)', { exact: true }),
    ).toBeInTheDocument()
  })

  it('does not offer Unassigned or submit while the session is missing', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/auth/session`, () => new HttpResponse(null, { status: 401 })),
    )
    renderLocationForm()
    expect(
      await screen.findByText('Could not confirm your access. Reload and try again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Unassigned')).toBeNull()
    expect(screen.queryByText('Operating unit (optional)')).toBeNull()
    await user.type(screen.getByLabelText(/^name$/i), 'Closed clinic')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    expect(postBody).toBeUndefined()
  })

  it('does not submit a unit-scoped location while operating units fail to load', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody('units'))),
      http.get(`${testApiBase}/api/operating-units`, () => new HttpResponse(null, { status: 500 })),
    )
    renderLocationForm()
    expect(
      await screen.findByText('Could not load operating units. Reload and try again.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Unassigned' })).toBeNull()
    await user.type(screen.getByLabelText(/^name$/i), 'Closed clinic')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    expect(postBody).toBeUndefined()
  })

  it('does not submit a unit-scoped location while operating units are loading', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody('units'))),
      http.get(`${testApiBase}/api/operating-units`, async () => {
        await gate
        return HttpResponse.json([])
      }),
    )
    renderLocationForm()
    expect(await screen.findByText('Loading operating units.')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/^name$/i), 'Closed clinic')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    expect(postBody).toBeUndefined()
    release()
  })

  it('asks for a practice before listing units when several practices are in scope', async () => {
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody('units'))),
      http.get(`${testApiBase}/api/ops-scope/practices`, () =>
        HttpResponse.json({
          practices: [
            {
              orgId: 1,
              orgSlug: 'org',
              name: 'Test Org',
              ehrSystem: null,
              ehrPracticeId: null,
              isSelf: true,
            },
            {
              orgId: 2,
              orgSlug: 'other',
              name: 'Other Org',
              ehrSystem: null,
              ehrPracticeId: null,
              isSelf: false,
            },
          ],
          selfOrgId: 1,
          selfOrgSlug: 'org',
          selfName: 'Test Org',
          canOwnNetworkScope: false,
          operationalScopeOrgCount: 2,
        }),
      ),
    )
    renderLocationForm()
    expect(
      await screen.findByText('Select a practice before assigning an operating unit.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Operating unit', { exact: true })).toBeInTheDocument()
    expect(screen.queryByText('Operating unit (optional)')).toBeNull()
  })

  it('posts a granted leaf when a unit-scoped caller chooses one', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/auth/session`, () => HttpResponse.json(sessionBody('units'))),
      http.get(`${testApiBase}/api/operating-units`, () =>
        HttpResponse.json([
          unitRow({ slug: 'north', name: 'North Ridge', ownerOrgSlug: 'org', kind: 'leaf' }),
        ]),
      ),
    )
    const onOpenChange = renderLocationForm()
    await user.click(await screen.findByLabelText('Operating unit', { exact: true }))
    await user.click(await screen.findByRole('option', { name: 'North Ridge' }))
    await user.type(screen.getByLabelText(/^name$/i), 'North clinic')
    await user.click(screen.getByRole('button', { name: /create location/i }))
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(postBody).toMatchObject({ name: 'North clinic', operatingUnitSlug: 'north' })
  })
})

function sessionBody(kind?: 'unrestricted' | 'none' | 'units') {
  return {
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
      ...(kind != null ? { nonclinicalScopeKind: kind } : {}),
    },
    impersonation: null,
  }
}

function renderLocationForm(location: LocationResponse | null = null) {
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
              element={<LocationForm open onOpenChange={onOpenChange} location={location} />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
  return onOpenChange
}

function unitRow(partial: {
  slug: string
  name: string
  ownerOrgSlug: string
  kind: 'leaf' | 'group'
}) {
  return {
    id: 1,
    slug: partial.slug,
    orgId: 1,
    ownerOrgSlug: partial.ownerOrgSlug,
    ownerName: partial.ownerOrgSlug,
    ownerEhrSystem: null,
    ownerEhrPracticeId: null,
    name: partial.name,
    code: null,
    kind: partial.kind,
    memberLeafUnits: [],
    memberLocations: [],
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  }
}
