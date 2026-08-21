import { UserMembershipsPanel } from '@/components/users/UserMembershipsPanel'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const deleted: string[] = []

function membership(orgId: number, orgSlug: string, orgName: string) {
  return {
    orgId,
    orgSlug,
    orgName,
    orgType: 2,
    isAdmin: false,
    isProvider: false,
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
})
