import { OperatingUnitForm } from '@/components/operational/OperatingUnitForm'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const server = setupServer(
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
        isPracticeGroup: false,
      },
      impersonation: null,
    }),
  ),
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
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('OperatingUnitForm', () => {
  it('describes a practice unit as optional (QVR-113-AC2d)', async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })
    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <OperatingUnitForm open onOpenChange={() => {}} unit={null} />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    expect(
      await screen.findByText('An optional group of locations within this practice.'),
    ).toBeInTheDocument()
  })
})
