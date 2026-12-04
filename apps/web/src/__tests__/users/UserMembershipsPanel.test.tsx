import { UserMembershipsPanel } from '@/components/users/UserMembershipsPanel'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const deleted: string[] = []

function membership(
  orgId: number,
  orgSlug: string,
  orgName: string,
  overrides: Partial<{
    orgType: number
    isPracticeGroup: boolean
    isAdmin: boolean
    isProvider: boolean
  }> = {},
) {
  return {
    orgId,
    orgSlug,
    orgName,
    orgType: overrides.orgType ?? 2,
    isPracticeGroup: overrides.isPracticeGroup ?? false,
    isAdmin: overrides.isAdmin ?? false,
    isProvider: overrides.isProvider ?? false,
    nonclinicalScope: 'none',
    operatingUnitSlugs: [],
    deactivatedAt: null,
  }
}

const server = setupServer(
  http.get(`${testApiBase}/api/users/usr/memberships`, () =>
    HttpResponse.json({
      memberships: [membership(1, 'platform', 'Platform'), membership(2, 'acme', 'Acme')],
    }),
  ),
  http.get(`${testApiBase}/api/users/invite-eligible-orgs`, () => HttpResponse.json({ orgs: [] })),
  http.get(`${testApiBase}/api/orgs`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/me/session`, () => HttpResponse.json({}, { status: 401 })),
  http.delete(`${testApiBase}/api/users/usr/memberships/:orgSlug`, ({ params }) => {
    deleted.push(String(params.orgSlug))
    return new HttpResponse(null, { status: 204 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }))
afterEach(() => {
  server.resetHandlers()
  deleted.length = 0
})
afterAll(() => server.close())

function renderPanel() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/admin/orgs/platform/users/usr']}>
          <Routes>
            <Route
              path="/admin/orgs/:slug/users/:userSlug"
              element={
                <UserMembershipsPanel
                  userSlug="usr"
                  userEmail="pat@acme.example"
                  homeOrgId={1}
                  showOperatorActions
                />
              }
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('UserMembershipsPanel home-org row', () => {
  it('explains why the home-org membership cannot be removed', async () => {
    renderPanel()

    const rows = await screen.findAllByRole('row')
    const homeRow = rows.find((r) => r.textContent?.includes('Platform'))!
    const removeButton = within(homeRow).getByRole('button', { name: /^remove$/i })
    expect(removeButton).toBeDisabled()

    fireEvent.focus(removeButton.parentElement!)
    expect(
      await screen.findAllByText(/Change the user’s home organization before removing/i),
    ).not.toHaveLength(0)
    expect(deleted).toHaveLength(0)
  })

  it('allows removing a non-home membership', async () => {
    renderPanel()

    const rows = await screen.findAllByRole('row')
    const otherRow = rows.find((r) => r.textContent?.includes('Acme'))!
    expect(within(otherRow).getByRole('button', { name: /^remove$/i })).toBeEnabled()
  })

  it('QVR-261-AC11: practice-group membership shows Manager/Provider controls + Entire practice group while regular Network shows Admin without Provider', async () => {
    server.use(
      http.get(`${testApiBase}/api/users/usr/memberships`, () =>
        HttpResponse.json({
          memberships: [
            membership(10, 'pgorg', 'PG Group', {
              orgType: 1,
              isPracticeGroup: true,
              isAdmin: false,
              isProvider: true,
            }),
            membership(20, 'plainnet', 'Plain Network', {
              orgType: 1,
              isPracticeGroup: false,
              isAdmin: false,
              isProvider: false,
            }),
          ],
        }),
      ),
      http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
      http.get(`${testApiBase}/api/users/usr/memberships/plainnet/feature-assignments`, () =>
        HttpResponse.json({
          userSlug: 'usr',
          orgSlug: 'plainnet',
          orgName: 'Plain Network',
          assignments: [],
          networkPractices: [{ slug: 'p1', name: 'Practice 1' }],
          eligibleFeatureKeys: ['operational.facilities.manage'],
          assignmentScope: 'practice-list',
        }),
      ),
      http.get(`${testApiBase}/api/users/usr/memberships/pgorg/feature-assignments`, () =>
        HttpResponse.json({
          userSlug: 'usr',
          orgSlug: 'pgorg',
          orgName: 'PG Group',
          assignments: [],
          networkPractices: [{ slug: 'p1', name: 'Practice 1' }],
          eligibleFeatureKeys: ['financial.dashboard.portfolio'],
          assignmentScope: 'practice-list',
        }),
      ),
    )

    renderPanel()

    const rows = await screen.findAllByRole('row')
    const pgRow = rows.find((r) => r.textContent?.includes('PG Group'))!
    expect(within(pgRow).getAllByText('Provider').length).toBeGreaterThanOrEqual(2)
    expect(within(pgRow).getByLabelText('Manager')).toBeInTheDocument()
    expect(within(pgRow).getByLabelText('Provider')).toBeChecked()
    expect(within(pgRow).getByText(/Entire practice group/i)).toBeInTheDocument()
    expect(within(pgRow).getByText('Assigned features')).toBeInTheDocument()

    const netRow = rows.find((r) => r.textContent?.includes('Plain Network'))!
    expect(within(netRow).getByText('User')).toBeInTheDocument()
    expect(within(netRow).getByLabelText('Admin')).toBeInTheDocument()
    expect(within(netRow).queryByLabelText('Provider')).not.toBeInTheDocument()
    expect(await within(netRow).findByText('Assigned features')).toBeInTheDocument()
    expect(await within(netRow).findByRole('button', { name: 'Assign feature' })).toBeEnabled()
  })

  it('hides assigned features on a platform row when nothing can be assigned', async () => {
    server.use(
      http.get(`${testApiBase}/api/users/usr/memberships`, () =>
        HttpResponse.json({
          memberships: [
            membership(1, 'platform', 'Platform', { orgType: 0, isAdmin: true }),
          ],
        }),
      ),
      http.get(`${testApiBase}/api/users/usr/memberships/platform/feature-assignments`, () =>
        HttpResponse.json({
          userSlug: 'usr',
          orgSlug: 'platform',
          orgName: 'Platform',
          assignments: [],
          networkPractices: [],
          eligibleFeatureKeys: [],
          assignmentScope: 'whole-organization',
        }),
      ),
    )

    renderPanel()
    const rows = await screen.findAllByRole('row')
    const platformRow = rows.find((r) => r.textContent?.includes('Platform'))!
    await waitFor(() => {
      expect(screen.queryByText(/Loading assigned features/)).not.toBeInTheDocument()
      expect(within(platformRow).queryByText('Assigned features')).not.toBeInTheDocument()
    })
  })

  it('keeps practice-list copy on a network that has no practices', async () => {
    server.use(
      http.get(`${testApiBase}/api/users/usr/memberships`, () =>
        HttpResponse.json({
          memberships: [
            membership(20, 'empty-net', 'Empty Network', { orgType: 1, isAdmin: true }),
          ],
        }),
      ),
      http.get(`${testApiBase}/api/users/usr/memberships/empty-net/feature-assignments`, () =>
        HttpResponse.json({
          userSlug: 'usr',
          orgSlug: 'empty-net',
          orgName: 'Empty Network',
          assignments: [],
          networkPractices: [],
          eligibleFeatureKeys: ['financial.dashboard.portfolio'],
          assignmentScope: 'practice-list',
        }),
      ),
    )

    renderPanel()
    expect(
      await screen.findByText('Per-person grants scoped to practices in Empty Network.'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Per-person grants on Empty Network.')).not.toBeInTheDocument()
  })
})
