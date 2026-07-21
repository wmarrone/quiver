import AdminOrgOverviewRoute from '@/routes/admin/orgs/[slug]/index'
import AdminOrgRelationshipsRoute from '@/routes/admin/orgs/[slug]/relationships'
import AdminOrgNetworkPanelRoute from '@/routes/admin/orgs/[slug]/network'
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
    expect(document.querySelector('#org-relationships')).toBeNull()
    expect(screen.queryByText('How this org connects')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /open users page/i })).not.toBeInTheDocument()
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
      expect(
        screen.getByRole('button', { name: 'Set portfolio network (ownership)' }),
      ).toBeInTheDocument(),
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
})
