import { AuthDomainUsersPanel } from '@/components/admin/authDomains/AuthDomainUsersPanel'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderPanel() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthDomainUsersPanel authDomainSlug="adslug" />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('AuthDomainUsersPanel', () => {
  it('shows empty state when the domain has no users', async () => {
    server.use(
      http.get(`${testApiBase}/api/auth-domains/adslug/users`, () =>
        HttpResponse.json({ users: [] }),
      ),
    )
    renderPanel()
    expect(await screen.findByText(/No users on this domain/i)).toBeInTheDocument()
  })

  it('lists users and links to the home-org user detail', async () => {
    server.use(
      http.get(`${testApiBase}/api/auth-domains/adslug/users`, () =>
        HttpResponse.json({
          users: [
            {
              slug: 'usr1',
              email: 'pat@acme.example',
              firstName: 'Pending',
              lastName: 'User',
              provisioningStatus: 'invited',
              deactivatedAt: null,
              homeOrgSlug: 'acme',
              homeOrgName: 'Acme Practice',
              homeOrgAffiliated: false,
              memberships: [],
            },
          ],
        }),
      ),
    )
    renderPanel()
    const link = await screen.findByRole('link', { name: /pat@acme.example/i })
    expect(link).toHaveAttribute('href', '/admin/orgs/acme/users/usr1')
    expect(screen.getByText(/Not affiliated/i)).toBeInTheDocument()
  })

  it('shows an error with retry when the list fails', async () => {
    server.use(
      http.get(`${testApiBase}/api/auth-domains/adslug/users`, () =>
        HttpResponse.json({ title: 'error' }, { status: 500 }),
      ),
    )
    renderPanel()
    expect(
      await screen.findByText(/Could not load users for this auth domain/i),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^retry$/i })).toBeInTheDocument()
  })
})
