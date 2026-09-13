import { useActiveOrgName } from '@/hooks/useActiveOrgName'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const principal = {
  id: 1,
  slug: 'user-1',
  email: 'a@b.com',
  firstName: 'A',
  lastName: 'B',
  orgId: 20,
  orgSlug: 'acme',
  orgType: 2,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  canAccessPhi: true,
  homeUserId: 1,
  homeOrgId: 20,
  homeOrgType: 2,
  homeIsAdmin: true,
}

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({ principal, impersonation: null }),
  ),
  http.get(`${testApiBase}/api/me/orgs`, () =>
    HttpResponse.json({
      orgs: [
        {
          orgId: 20,
          orgSlug: 'acme',
          orgName: 'Acme Hearing',
          orgType: 2,
          isAdmin: true,
          isProvider: false,
          ehrSystem: 1,
          ehrPracticeId: '1333',
        },
      ],
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  qc.setQueryData(['session', null], { principal, impersonation: null })
  return (
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>
  )
}

describe('useActiveOrgName', () => {
  it('appends the EHR binding to the active org legal name', async () => {
    const { result } = renderHook(() => useActiveOrgName(), { wrapper })
    await waitFor(() => {
      expect(result.current).toBe('Acme Hearing (Suno 1333)')
    })
  })
})
