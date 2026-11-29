import { UserList } from '@/components/users/UserList'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import {
  ORG_TYPE_BY_KEY,
  type CdrEhrUserResponse,
  type LocationResponse,
  type UserResponse,
} from '@quiver/types'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const endPresenterSessionNow = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('@/features/presenter/presenterRuntime', () => ({
  endPresenterSessionNow,
}))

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

const activeUser: UserResponse = {
  id: 1,
  slug: 'u1',
  email: 'alice@clinic.example',
  firstName: 'Alice',
  lastName: 'Admin',
  orgId: 1,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  provisioningStatus: 'active',
  ehrUserSlug: null,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  locationIds: [10],
  nonclinicalScope: 'practice',
  operatingUnitSlugs: [],
}

const memberUser: UserResponse = {
  ...activeUser,
  id: 2,
  slug: 'u2',
  email: 'bob@clinic.example',
  firstName: 'Bob',
  lastName: 'Member',
  isAdmin: false,
  isProvider: false,
  deactivatedAt: null,
}

const deactivatedUser: UserResponse = {
  ...memberUser,
  id: 3,
  slug: 'u3',
  email: 'carl@clinic.example',
  firstName: 'Carl',
  lastName: 'Former',
  deactivatedAt: '2025-02-01T00:00:00.000Z',
}

const ehrOnlyStaff: CdrEhrUserResponse = {
  id: 50,
  slug: 'ehr1',
  givenName: 'Dana',
  familyName: 'Provider',
  fullName: 'Dana Provider',
  email: 'dana@clinic.example',
  title: 'Audiologist',
  roleCode: 'provider',
  isProvider: true,
  isProviderOverridden: false,
  deactivatedAt: null,
  ehrUpdatedAt: '2025-01-01T00:00:00.000Z',
}

const ehrNoEmailStaff: CdrEhrUserResponse = {
  ...ehrOnlyStaff,
  id: 51,
  slug: 'ehr2',
  givenName: 'Evan',
  familyName: 'Noemail',
  fullName: 'Evan Noemail',
  email: null,
}

const userRequests: string[] = []
const ehrUserRequests: string[] = []

const sessionPrincipal = {
  id: 99,
  slug: 'sess',
  email: 'admin@clinic.example',
  firstName: 'S',
  lastName: 'Admin',
  orgId: 1,
  orgSlug: 'clinic',
  orgType: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  canAccessPhi: true,
  homeUserId: 99,
  homeOrgId: 1,
  homeOrgType: ORG_TYPE_BY_KEY.get('aud_practice')!.code,
  homeIsAdmin: true,
}

const platformCode = ORG_TYPE_BY_KEY.get('platform')!.code
const operatorSessionPrincipal = {
  id: 200,
  slug: 'operator',
  email: 'operator@platform.example',
  firstName: 'Plat',
  lastName: 'Op',
  orgId: 900,
  orgSlug: 'platform',
  orgType: platformCode,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  canAccessPhi: true,
  homeUserId: 200,
  homeOrgId: 900,
  homeOrgType: platformCode,
  homeIsAdmin: true,
}

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({ principal: sessionPrincipal, impersonation: null }),
  ),
  http.get(`${testApiBase}/api/me/feature-access`, () =>
    HttpResponse.json({
      features: ['org-admin.users.manage', 'operational.facilities.manage'],
      navSections: [],
      denied: {},
    }),
  ),
  http.get(`${testApiBase}/api/users/location-options`, () =>
    HttpResponse.json([
      { id: loc.id, slug: loc.slug, name: loc.name, deactivatedAt: loc.deactivatedAt },
    ]),
  ),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([loc])),
  http.get(`${testApiBase}/api/users`, ({ request }) => {
    userRequests.push(request.url)
    const url = new URL(request.url)
    const includeDeactivated = url.searchParams.get('includeDeactivated') === 'true'
    const isAdmin = url.searchParams.get('isAdmin')
    const locationId = url.searchParams.get('locationId')
    let rows: UserResponse[] = [activeUser, memberUser, deactivatedUser]
    if (!includeDeactivated) {
      rows = rows.filter((u) => u.deactivatedAt == null)
    }
    if (isAdmin === 'true') {
      rows = rows.filter((u) => u.isAdmin)
    }
    if (isAdmin === 'false') {
      rows = rows.filter((u) => !u.isAdmin)
    }
    if (locationId != null) {
      const id = Number(locationId)
      rows = rows.filter((u) => u.locationIds.includes(id))
    }
    return HttpResponse.json(rows)
  }),
  http.get(`${testApiBase}/api/users/invite-domains`, () =>
    HttpResponse.json({ domains: [{ domain: 'clinic.example' }] }),
  ),
  http.get(`${testApiBase}/api/users/invite-eligible-orgs`, () => HttpResponse.json({ orgs: [] })),
  http.get(`${testApiBase}/api/users/:slug/memberships`, () =>
    HttpResponse.json({ memberships: [] }),
  ),
  http.get(`${testApiBase}/api/cdr/ehr-users`, ({ request }) => {
    ehrUserRequests.push(request.url)
    const url = new URL(request.url)
    const includeDeactivated = url.searchParams.get('includeDeactivated') === 'true'
    let rows: CdrEhrUserResponse[] = [ehrOnlyStaff]
    if (!includeDeactivated) {
      rows = rows.filter((u) => u.deactivatedAt == null)
    }
    return HttpResponse.json(rows)
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  userRequests.length = 0
  ehrUserRequests.length = 0
})
afterAll(() => server.close())

describe('UserList', () => {
  it('lists active users and hides deactivated by default', async () => {
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(screen.getByText('bob@clinic.example')).toBeInTheDocument()
    expect(screen.queryByText('carl@clinic.example')).not.toBeInTheDocument()
    expect(userRequests.some((u) => u.includes('includeDeactivated=false'))).toBe(true)
  })

  it('shows deactivated users when toggle is on', async () => {
    const user = userEvent.setup()
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(screen.queryByText('carl@clinic.example')).not.toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: /show deactivated/i }))
    await waitFor(() => expect(screen.getByText('carl@clinic.example')).toBeInTheDocument())
    expect(userRequests.some((u) => u.includes('includeDeactivated=true'))).toBe(true)
  })

  it('filters by email search', async () => {
    const user = userEvent.setup()
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    await user.type(screen.getByPlaceholderText(/name or email/i), 'bob')
    expect(screen.queryByText('alice@clinic.example')).not.toBeInTheDocument()
    expect(screen.getByText('bob@clinic.example')).toBeInTheDocument()
  })

  it('applies admins-only filter via API', async () => {
    const user = userEvent.setup()
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    await user.click(screen.getByRole('switch', { name: /show deactivated/i }))
    await waitFor(() => expect(screen.getByText('carl@clinic.example')).toBeInTheDocument())
    const [roleSelect] = screen.getAllByRole('combobox')
    await user.click(roleSelect)
    await user.click(await screen.findByRole('option', { name: /^managers only$/i }))
    await waitFor(() => {
      expect(userRequests.some((u) => u.includes('isAdmin=true'))).toBe(true)
    })
    expect(screen.getByText('alice@clinic.example')).toBeInTheDocument()
    expect(screen.queryByText('bob@clinic.example')).not.toBeInTheDocument()
    expect(screen.queryByText('carl@clinic.example')).not.toBeInTheDocument()
  })

  it('loads EHR staff for practice orgs and shows source column', async () => {
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('dana@clinic.example')).toBeInTheDocument())
    expect(screen.getByText('EHR')).toBeInTheDocument()
    expect(ehrUserRequests.length).toBeGreaterThan(0)
  })

  it('shows Impersonate for platform operator on admin org users route', async () => {
    const user = userEvent.setup()
    let posted: unknown
    let impersonationStarted = false
    endPresenterSessionNow.mockImplementation(async () => {
      expect(impersonationStarted).toBe(false)
    })
    server.use(
      http.get(`${testApiBase}/auth/session`, () =>
        HttpResponse.json({ principal: operatorSessionPrincipal, impersonation: null }),
      ),
      http.post(`${testApiBase}/api/me/impersonate`, async ({ request }) => {
        impersonationStarted = true
        posted = await request.json()
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const origLoc = window.location
    const assignMock = vi.fn()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLoc, assign: assignMock },
    })
    try {
      renderWithProviders(
        <UserList
          showOperatorImpersonate
          effectiveOrgTypeForUsers={ORG_TYPE_BY_KEY.get('aud_practice')!.code}
        />,
        { path: '/admin/orgs/:slug/users', initialEntries: ['/admin/orgs/acme/users'] },
      )

      await waitFor(() => expect(screen.getByText('bob@clinic.example')).toBeInTheDocument())
      expect(
        screen.getAllByRole('button', { name: /^Impersonate$/i }).length,
      ).toBeGreaterThanOrEqual(1)
      await user.click(screen.getAllByRole('button', { name: /^Impersonate$/i })[0]!)
      await waitFor(() => expect(posted).toEqual({ userId: 1 }))
      expect(endPresenterSessionNow).toHaveBeenCalledWith('acting_as_change')
      expect(impersonationStarted).toBe(true)
      await waitFor(() => expect(assignMock).toHaveBeenCalledWith('/'))
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: origLoc })
    }
  })

  it('disables Impersonate for platform org administrators in the platform org', async () => {
    server.use(
      http.get(`${testApiBase}/auth/session`, () =>
        HttpResponse.json({ principal: operatorSessionPrincipal, impersonation: null }),
      ),
    )
    renderWithProviders(
      <UserList showOperatorImpersonate effectiveOrgTypeForUsers={platformCode} />,
      { path: '/admin/orgs/:slug/users', initialEntries: ['/admin/orgs/platform-org/users'] },
    )
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(screen.getByRole('heading', { name: 'Platform Users' })).toBeInTheDocument()
    const impersonateButtons = screen.getAllByRole('button', { name: /^Impersonate$/i })
    expect(impersonateButtons.length).toBeGreaterThanOrEqual(2)
    expect(impersonateButtons[0]).toBeDisabled()
    expect(impersonateButtons[1]).not.toBeDisabled()
  })

  it('hides Add user and disables Invite when the practice has no active auth domain', async () => {
    server.use(
      http.get(`${testApiBase}/api/users/invite-domains`, () => HttpResponse.json({ domains: [] })),
    )
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('dana@clinic.example')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: /^Add user$/i })).not.toBeInTheDocument()
    expect(
      screen.getByText(/platform administrator needs to add an active auth domain/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Invite$/i })).toBeDisabled()
  })

  it('shows Add user and Invite when the practice has an active invite domain', async () => {
    let invited: unknown
    server.use(
      http.post(`${testApiBase}/api/users/invite-from-ehr`, async ({ request }) => {
        invited = await request.json()
        return HttpResponse.json(
          { ...activeUser, id: 80, slug: 'invited', email: 'dana@clinic.example' },
          { status: 201 },
        )
      }),
    )
    const user = userEvent.setup()
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('dana@clinic.example')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /^Add user$/i })).toBeInTheDocument()
    const invite = screen.getByRole('button', { name: /^Invite$/i })
    expect(invite).toBeEnabled()
    await user.click(invite)
    await waitFor(() => expect(invited).toEqual({ ehrUserSlug: 'ehr1' }))
  })

  it('disables Invite when the EHR staff row has no email', async () => {
    server.use(
      http.get(`${testApiBase}/api/cdr/ehr-users`, () => HttpResponse.json([ehrNoEmailStaff])),
    )
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('Evan Noemail')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /^Invite$/i })).toBeDisabled()
  })

  it('shows Configure auth domain for an operator when the effective org has no domain', async () => {
    server.use(
      http.get(`${testApiBase}/auth/session`, () =>
        HttpResponse.json({ principal: operatorSessionPrincipal, impersonation: null }),
      ),
      http.get(`${testApiBase}/api/users/invite-domains`, () => HttpResponse.json({ domains: [] })),
    )
    renderWithProviders(
      <UserList effectiveOrgTypeForUsers={ORG_TYPE_BY_KEY.get('aud_practice')!.code} />,
      { path: '/admin/orgs/:slug/users', initialEntries: ['/admin/orgs/acme/users'] },
    )
    await waitFor(() =>
      expect(screen.getByRole('link', { name: /configure auth domain/i })).toBeInTheDocument(),
    )
    expect(screen.getByRole('link', { name: /configure auth domain/i })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/auth-domains',
    )
    expect(screen.queryByRole('button', { name: /^Add user$/i })).not.toBeInTheDocument()
  })

  it('does not use the operator home org type on an admin practice users page', async () => {
    server.use(
      http.get(`${testApiBase}/auth/session`, () =>
        HttpResponse.json({ principal: operatorSessionPrincipal, impersonation: null }),
      ),
      http.get(`${testApiBase}/api/users/invite-domains`, () => HttpResponse.json({ domains: [] })),
    )
    renderWithProviders(<UserList />, {
      path: '/admin/orgs/:slug/users',
      initialEntries: ['/admin/orgs/acme/users'],
    })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Add user$/i })).not.toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: 'Platform Users' })).not.toBeInTheDocument()
    expect(
      screen.queryByText(/platform administrator needs to add an active auth domain/i),
    ).not.toBeInTheDocument()
  })

  it('hides Add user and offers retry when invite-domains fails', async () => {
    server.use(
      http.get(`${testApiBase}/api/users/invite-domains`, () =>
        HttpResponse.json({ title: 'Error' }, { status: 500 }),
      ),
    )
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() =>
      expect(screen.getByText(/could not load email domains/i)).toBeInTheDocument(),
    )
    expect(screen.queryByRole('button', { name: /^Add user$/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Retry$/i })).toBeInTheDocument()
  })

  it('disables Invite when the EHR email domain is not an invite domain', async () => {
    server.use(
      http.get(`${testApiBase}/api/cdr/ehr-users`, () =>
        HttpResponse.json([{ ...ehrOnlyStaff, email: 'dana@other.example' }]),
      ),
    )
    const user = userEvent.setup()
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('dana@other.example')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /^Add user$/i })).toBeInTheDocument()
    const invite = screen.getByRole('button', { name: /^Invite$/i })
    expect(invite).toBeDisabled()
    await user.hover(invite.parentElement!)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      /domain is not configured for this organization/i,
    )
  })

  it('shows Cannot invite users yet when the roster is empty and there is no auth domain', async () => {
    server.use(
      http.get(`${testApiBase}/api/users`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/cdr/ehr-users`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/users/invite-domains`, () => HttpResponse.json({ domains: [] })),
    )
    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText(/cannot invite users yet/i)).toBeInTheDocument())
    expect(screen.queryByText(/add a user to get started/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add user$/i })).not.toBeInTheDocument()
  })

  it('keeps Add user on Platform even when invite-domains is empty', async () => {
    server.use(
      http.get(`${testApiBase}/api/users/invite-domains`, () => HttpResponse.json({ domains: [] })),
    )
    renderWithProviders(<UserList effectiveOrgTypeForUsers={platformCode} />, {
      path: '/admin/orgs/:slug/users',
      initialEntries: ['/admin/orgs/platform-org/users'],
    })
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: /^Add user$/i })).toBeInTheDocument()
    expect(
      screen.queryByText(/platform administrator needs to add an active auth domain/i),
    ).not.toBeInTheDocument()
  })

  it('QVR-261-AC11: practice-group UserList renders Manager/PCC roles while keeping EHR-user columns hidden', async () => {
    const networkCode = ORG_TYPE_BY_KEY.get('network')!.code
    renderWithProviders(
      <UserList effectiveOrgTypeForUsers={networkCode} isPracticeGroupForUsers />,
      {
        path: '/admin/orgs/:slug/users',
        initialEntries: ['/admin/orgs/pg-org/users'],
      },
    )
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(screen.getByText('Manager')).toBeInTheDocument()
    expect(screen.getByText('PCC')).toBeInTheDocument()
    expect(screen.queryByText('EHR provider')).not.toBeInTheDocument()
    expect(screen.queryByText('Source')).not.toBeInTheDocument()
    expect(ehrUserRequests).toHaveLength(0)
  })

  it('QVR-176: regular Network Admin without facilities sees work locations via /api/users/location-options without calling /api/locations', async () => {
    const networkCode = ORG_TYPE_BY_KEY.get('network')!.code
    let locationsCalled = 0
    let locationOptionsCalled = 0
    server.use(
      http.get(`${testApiBase}/auth/session`, () =>
        HttpResponse.json({
          principal: {
            ...sessionPrincipal,
            orgSlug: 'net-1',
            orgType: networkCode,
            homeOrgType: networkCode,
            isPracticeGroup: false,
          },
          impersonation: null,
        }),
      ),
      http.get(`${testApiBase}/api/me/feature-access`, () =>
        HttpResponse.json({
          features: ['org-admin.users.manage'],
          navSections: [],
          denied: {},
        }),
      ),
      http.get(`${testApiBase}/api/locations`, () => {
        locationsCalled += 1
        return HttpResponse.json({ title: 'Forbidden', status: 403 }, { status: 403 })
      }),
      http.get(`${testApiBase}/api/users/location-options`, () => {
        locationOptionsCalled += 1
        return HttpResponse.json([{ id: 10, slug: 'hq', name: 'Network HQ', deactivatedAt: null }])
      }),
      http.get(`${testApiBase}/api/orgs/net-1/feature-holders`, () =>
        HttpResponse.json({
          orgSlug: 'net-1',
          orgName: 'North Network',
          orgType: networkCode,
          isPracticeGroup: false,
          featureKey: null,
          practiceSlug: null,
          holders: [],
          members: [],
          countsByFeature: {},
          networkPractices: [{ slug: 'prac-a', name: 'Practice A' }],
        }),
      ),
    )

    renderWithProviders(<UserList />, { path: '/users', initialEntries: ['/users'] })
    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(locationsCalled).toBe(0)
    expect(locationOptionsCalled).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Failed to load users.')).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Locations' })).toBeInTheDocument()
    expect(screen.getAllByText('Network HQ').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('combobox', { name: 'Has feature' })).toBeInTheDocument()
  })

  it('QVR-176: filters Users list by ?featureKey= via /api/orgs/:slug/feature-holders', async () => {
    const networkCode = ORG_TYPE_BY_KEY.get('network')!.code
    server.use(
      http.get(`${testApiBase}/api/orgs/net-1/feature-holders`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('featureKey')).toBe('operational.facilities.manage')
        return HttpResponse.json({
          orgSlug: 'net-1',
          orgName: 'North Network',
          orgType: networkCode,
          isPracticeGroup: false,
          featureKey: 'operational.facilities.manage',
          practiceSlug: null,
          holders: [
            {
              userSlug: activeUser.slug,
              displayName: 'Alice Admin',
              email: activeUser.email ?? '',
              roleKeys: ['org_admin'],
              roleLabel: 'Admin',
              source: 'assignment',
              allPractices: true,
              practices: [],
              assignmentSlug: 'fa1',
            },
          ],
          countsByFeature: { 'operational.facilities.manage': 1 },
          networkPractices: [{ slug: 'prac-a', name: 'Practice A' }],
        })
      }),
    )

    renderWithProviders(<UserList effectiveOrgTypeForUsers={networkCode} />, {
      path: '/admin/orgs/:slug/users',
      initialEntries: ['/admin/orgs/net-1/users?featureKey=operational.facilities.manage'],
    })

    await waitFor(() => expect(screen.getByText('alice@clinic.example')).toBeInTheDocument())
    expect(screen.queryByText('bob@clinic.example')).not.toBeInTheDocument()
  })
})
