import { useSetActiveOrgMutation } from '@/hooks/useMyOrgs'
import {
  clinicalPracticeStorageKey,
  writeClinicalPracticeSlug,
} from '@/lib/clinicalPracticeStorage'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const assign = vi.fn()

vi.stubGlobal('location', { ...window.location, assign })

const networkPrincipal = {
  id: 1,
  slug: 'net-user',
  email: 'net@example.com',
  firstName: 'Net',
  lastName: 'User',
  orgId: 10,
  orgSlug: 'arrow-network',
  orgType: 1,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  canAccessPhi: true,
  homeUserId: 1,
  homeOrgId: 10,
  homeOrgType: 1,
  homeIsAdmin: true,
}

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({ principal: networkPrincipal, impersonation: null }),
  ),
  http.post(`${testApiBase}/api/me/active-org`, () => new HttpResponse(null, { status: 204 })),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  sessionStorage.clear()
  assign.mockClear()
})
afterAll(() => server.close())

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  qc.setQueryData(['session', null], { principal: networkPrincipal, impersonation: null })
  return (
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>
  )
}

describe('useSetActiveOrgMutation', () => {
  it('clears user+hat clinical practice storage on hat switch', async () => {
    writeClinicalPracticeSlug('net-user', 'arrow-network', 'hub')
    writeClinicalPracticeSlug('other-user', 'arrow-network', 'spoke')

    const { result } = renderHook(() => useSetActiveOrgMutation(), { wrapper })
    await waitFor(() => {
      expect(result.current.mutate).toBeTypeOf('function')
    })

    result.current.mutate('other-hat')

    await waitFor(() => {
      expect(
        sessionStorage.getItem(clinicalPracticeStorageKey('net-user', 'arrow-network')),
      ).toBeNull()
    })
    expect(sessionStorage.getItem(clinicalPracticeStorageKey('other-user', 'arrow-network'))).toBe(
      'spoke',
    )
  })
})
