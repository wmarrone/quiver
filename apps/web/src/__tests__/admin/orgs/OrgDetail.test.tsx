import AdminOrgOverviewRoute from '@/routes/admin/orgs/[slug]/index'
import AdminOrgRelationshipsRoute from '@/routes/admin/orgs/[slug]/relationships'
import AdminOrgNetworkPanelRoute from '@/routes/admin/orgs/[slug]/network'
import AdminOrgOperatingUnitsRoute from '@/routes/admin/orgs/[slug]/operating-units'
import AdminOrgOperatingUnitDetailRoute from '@/routes/admin/orgs/[slug]/operating-units/[unitSlug]'
import AdminOrgLocationTagsRoute from '@/routes/admin/orgs/[slug]/location-tags'
import AdminOrgLocationTagDetailRoute from '@/routes/admin/orgs/[slug]/location-tags/[tagSlug]'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import { screen, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const org = {
  id: 1,
  slug: 'acme',
  name: 'Acme',
  type: 2,
  isHipaaCe: false,
  ehrSystem: null,
  ehrPracticeId: null,
  isPracticeGroup: false,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
}

const server = setupServer(
  http.get(`${testApiBase}/api/orgs/acme`, () => HttpResponse.json(org)),
  http.get(`${testApiBase}/api/orgs/acme/relationships`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/orgs/acme/network`, () =>
    HttpResponse.json({ orgs: [org], relationships: [] }),
  ),
  http.get(`${testApiBase}/api/orgs/acme/auth-domains`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/org-relationships`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json([org])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-licenses`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [
        {
          orgId: 1,
          orgSlug: 'acme',
          name: 'Acme',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: true,
        },
      ],
      selfOrgId: 1,
      selfOrgSlug: 'acme',
      selfName: 'Acme',
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    }),
  ),
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'op-1',
        email: 'op@example.com',
        firstName: 'Op',
        lastName: 'erator',
        orgId: 99,
        orgSlug: 'platform',
        orgType: 0,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 99,
        homeOrgType: 0,
        homeIsAdmin: true,
      },
      impersonation: null,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('Admin org detail section routes', () => {
  it('overview shows org header and overview panel only', async () => {
    renderWithProviders(<AdminOrgOverviewRoute />, {
      path: '/admin/orgs/:slug',
      initialEntries: ['/admin/orgs/acme'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Acme' })).toBeInTheDocument(),
    )
    expect(screen.getByText('HIPAA covered entity')).toBeInTheDocument()
    expect(screen.getByText('Operating units')).toBeInTheDocument()
    expect(screen.getByText('Location tags')).toBeInTheDocument()
    const groupingLinks = screen.getAllByRole('link', { name: 'View and edit' })
    expect(groupingLinks).toHaveLength(2)
    expect(groupingLinks[0]).toHaveAttribute('href', '/admin/orgs/acme/operating-units')
    expect(groupingLinks[1]).toHaveAttribute('href', '/admin/orgs/acme/location-tags')
    expect(document.querySelector('#org-relationships')).toBeNull()
    expect(screen.queryByText('How this org connects')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /open users page/i })).not.toBeInTheDocument()
  })

  it('overview heading includes EHR binding when set', async () => {
    const bound = { ...org, ehrSystem: 1, ehrPracticeId: '1333' }
    server.use(
      http.get(`${testApiBase}/api/orgs/acme`, () => HttpResponse.json(bound)),
      http.get(`${testApiBase}/api/orgs/acme/network`, () =>
        HttpResponse.json({ orgs: [bound], relationships: [] }),
      ),
      http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json([bound])),
    )
    renderWithProviders(<AdminOrgOverviewRoute />, {
      path: '/admin/orgs/:slug',
      initialEntries: ['/admin/orgs/acme'],
    })
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { level: 1, name: 'Acme (Suno 1333)' }),
      ).toBeInTheDocument(),
    )
  })

  it('practice-group overview links operating units and does not add location tags', async () => {
    const groupOrg = {
      ...org,
      slug: 'arrow-group',
      name: 'Arrow Group',
      type: 1,
      isHipaaCe: true,
      isPracticeGroup: true,
    }
    server.use(
      http.get(`${testApiBase}/api/orgs/arrow-group`, () => HttpResponse.json(groupOrg)),
      http.get(`${testApiBase}/api/orgs/arrow-group/relationships`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/orgs/arrow-group/network`, () =>
        HttpResponse.json({ orgs: [groupOrg], relationships: [] }),
      ),
      http.get(`${testApiBase}/api/orgs/arrow-group/auth-domains`, () => HttpResponse.json([])),
    )
    renderWithProviders(<AdminOrgOverviewRoute />, {
      path: '/admin/orgs/:slug',
      initialEntries: ['/admin/orgs/arrow-group'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Arrow Group' })).toBeInTheDocument(),
    )
    expect(screen.getByText('Practice Group')).toBeInTheDocument()
    expect(screen.getByText('Operating units')).toBeInTheDocument()
    expect(screen.queryByText('Location tags')).not.toBeInTheDocument()
    const groupingLinks = screen.getAllByRole('link', { name: 'View and edit' })
    expect(groupingLinks).toHaveLength(1)
    expect(groupingLinks[0]).toHaveAttribute('href', '/admin/orgs/arrow-group/operating-units')
  })

  it('relationships section shows relationship actions', async () => {
    renderWithProviders(<AdminOrgRelationshipsRoute />, {
      path: '/admin/orgs/:slug/relationships',
      initialEntries: ['/admin/orgs/acme/relationships'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Relationships' })).toBeInTheDocument(),
    )
    expect(document.querySelector('#org-relationships')).not.toBeNull()
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Set parent network' }).length).toBeGreaterThan(
        0,
      ),
    )
  })

  it('network section shows graph and full-view control', async () => {
    renderWithProviders(<AdminOrgNetworkPanelRoute />, {
      path: '/admin/orgs/:slug/network',
      initialEntries: ['/admin/orgs/acme/network'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Network' })).toBeInTheDocument(),
    )
    expect(screen.getByText('How this org connects')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /open full view/i })).toBeInTheDocument()
  })

  it('operating units section lists units for the practice', async () => {
    renderWithProviders(<AdminOrgOperatingUnitsRoute />, {
      path: '/admin/orgs/:slug/operating-units',
      initialEntries: ['/admin/orgs/acme/operating-units'],
    })
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { level: 1, name: 'Operating units' }),
      ).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Add operating unit/i })).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText('No operating units', { exact: true })).toBeInTheDocument(),
    )
    expect(screen.queryByText(/yet/i)).toBeNull()
  })

  it('operating unit cards stay on the admin org route', async () => {
    const unit = {
      id: 1,
      slug: 'core',
      orgId: 1,
      ownerOrgSlug: 'acme',
      ownerName: 'Acme',
      ownerEhrSystem: null,
      ownerEhrPracticeId: null,
      name: 'Core',
      code: null,
      kind: 'leaf' as const,
      memberLeafUnits: [],
      memberLocations: [],
      deactivatedAt: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    server.use(http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([unit])))
    renderWithProviders(<AdminOrgOperatingUnitsRoute />, {
      path: '/admin/orgs/:slug/operating-units',
      initialEntries: ['/admin/orgs/acme/operating-units'],
    })
    await waitFor(() => expect(screen.getByRole('link', { name: 'Open unit' })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Open unit' })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/operating-units/core',
    )
    expect(screen.getByRole('link', { name: 'Core' })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/operating-units/core',
    )
  })

  it('operating unit detail stays under the admin org', async () => {
    const unit = {
      id: 1,
      slug: 'core',
      orgId: 1,
      ownerOrgSlug: 'acme',
      ownerName: 'Acme',
      ownerEhrSystem: null,
      ownerEhrPracticeId: null,
      name: 'Core',
      code: null,
      kind: 'leaf' as const,
      memberLeafUnits: [],
      memberLocations: [],
      deactivatedAt: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    server.use(
      http.get(`${testApiBase}/api/operating-units/:slug`, ({ params }) => {
        if (params.slug === 'core') return HttpResponse.json(unit)
        return HttpResponse.json({ title: 'Not found' }, { status: 404 })
      }),
    )
    renderWithProviders(<AdminOrgOperatingUnitDetailRoute />, {
      path: '/admin/orgs/:slug/operating-units/:unitSlug',
      initialEntries: ['/admin/orgs/acme/operating-units/core'],
    })
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Core' })).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Operating units' })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/operating-units',
    )
    const acmeLinks = screen.getAllByRole('link', { name: 'Acme' })
    expect(acmeLinks.length).toBeGreaterThan(0)
    for (const link of acmeLinks) {
      expect(link).toHaveAttribute('href', '/admin/orgs/acme')
    }
    expect(screen.getByRole('button', { name: /Assign locations/i })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add location/i })).not.toBeInTheDocument()
  })

  it('location tags section lists tags for the practice', async () => {
    renderWithProviders(<AdminOrgLocationTagsRoute />, {
      path: '/admin/orgs/:slug/location-tags',
      initialEntries: ['/admin/orgs/acme/location-tags'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Location tags' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Add location tag/i })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/No location tags yet/i)).toBeInTheDocument())
  })

  it('location tag rows stay on the admin org route', async () => {
    const tag = {
      id: 1,
      slug: 'ohio',
      orgId: 1,
      ownerOrgSlug: 'acme',
      ownerName: 'Acme',
      ownerEhrSystem: null,
      ownerEhrPracticeId: null,
      name: 'Ohio market',
      deactivatedAt: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    server.use(http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([tag])))
    renderWithProviders(<AdminOrgLocationTagsRoute />, {
      path: '/admin/orgs/:slug/location-tags',
      initialEntries: ['/admin/orgs/acme/location-tags'],
    })
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Ohio market' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('link', { name: 'Ohio market' })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/location-tags/ohio',
    )
  })

  it('location tag detail stays under the admin org', async () => {
    const tag = {
      id: 1,
      slug: 'ohio',
      orgId: 1,
      ownerOrgSlug: 'acme',
      ownerName: 'Acme',
      ownerEhrSystem: null,
      ownerEhrPracticeId: null,
      name: 'Ohio market',
      deactivatedAt: null,
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
    }
    server.use(
      http.get(`${testApiBase}/api/location-tags/:slug`, ({ params }) => {
        if (params.slug === 'ohio') return HttpResponse.json(tag)
        return HttpResponse.json({ title: 'Not found' }, { status: 404 })
      }),
    )
    renderWithProviders(<AdminOrgLocationTagDetailRoute />, {
      path: '/admin/orgs/:slug/location-tags/:tagSlug',
      initialEntries: ['/admin/orgs/acme/location-tags/ohio'],
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Ohio market' })).toBeInTheDocument(),
    )
    expect(screen.getByRole('button', { name: /Assign locations/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Location tags' })).toHaveAttribute(
      'href',
      '/admin/orgs/acme/location-tags',
    )
  })
})
