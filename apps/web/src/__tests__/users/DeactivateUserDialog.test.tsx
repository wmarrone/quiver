import { DeactivateUserDialog } from '@/components/users/DeactivateUserDialog'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import type { UserResponse } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const userRow: UserResponse = {
  id: 5,
  slug: 'u5',
  email: 'pat@clinic.example',
  firstName: 'Pat',
  lastName: 'User',
  orgId: 1,
  isAdmin: false,
  isProvider: false,
  cognitoSub: 'sub-1',
  provisioningStatus: 'active',
  ehrUserSlug: null,
  deactivatedAt: null,
  createdAt: '2025-01-01T00:00:00.000Z',
  updatedAt: '2025-01-01T00:00:00.000Z',
  locationIds: [],
  nonclinicalScope: 'none',
  operatingUnitSlugs: [],
}

let deleteCalled = false

const server = setupServer(
  http.delete(`${testApiBase}/api/users/u5`, () => {
    deleteCalled = true
    return new HttpResponse(null, { status: 204 })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  deleteCalled = false
})
afterAll(() => server.close())

describe('DeactivateUserDialog', () => {
  it('shows warning copy about sessions and next request', () => {
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/users']}>
            <Routes>
              <Route
                path="/users"
                element={<DeactivateUserDialog user={userRow} open onOpenChange={onOpenChange} />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )
    expect(
      screen.getByText(/Deactivated users will be denied on their next request/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/Active sessions remain until expiration/i)).toBeInTheDocument()
  })

  it('submits DELETE when confirmed', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/users']}>
            <Routes>
              <Route
                path="/users"
                element={<DeactivateUserDialog user={userRow} open onOpenChange={onOpenChange} />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )
    await user.click(screen.getByRole('button', { name: /deactivate user/i }))
    expect(deleteCalled).toBe(true)
  })
})
