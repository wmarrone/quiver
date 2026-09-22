import { testApiBase } from '@/__tests__/test-utils'
import { TriageWorklistsPage } from '@/components/operational/TriageWorklistsPage'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { RequireAnyFeatureLayout } from '@/routes/RequireAnyFeatureLayout'
import { RequirePhiAccess } from '@/routes/RequirePhiAccess'
import type { FeatureAccessResponse, FeatureDecision, FeatureKey } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName, mockOrgContext, mockFeatureAccess } = vi.hoisted(
  () => ({
    mockSessionQuery: vi.fn(),
    mockActiveOrgName: vi.fn(),
    mockOrgContext: vi.fn(() => ({ xOrgContext: undefined })),
    mockFeatureAccess: vi.fn(),
  }),
)

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => mockSessionQuery(),
}))

vi.mock('@/hooks/useActiveOrgName', () => ({
  useActiveOrgName: () => mockActiveOrgName(),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useOrgContext: () => mockOrgContext(),
  useAdminOrgContext: () => mockOrgContext(),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => mockFeatureAccess(),
}))

let worklistHits = 0

const server = setupServer(
  http.get(`${testApiBase}/api/financial/:view/worklist`, () => {
    worklistHits += 1
    return HttpResponse.json({
      view: 'practice',
      kind: 'undelivered-devices',
      items: [
        {
          slug: 'line-secret',
          patientDisplayName: 'Hidden Patient',
          locationName: 'Main',
          amountCents: '1000',
        },
      ],
      page: 1,
      pageSize: 25,
      total: 1,
    })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  worklistHits = 0
})
afterAll(() => server.close())

function principal(canAccessPhi: boolean) {
  return {
    id: 1,
    slug: 'user-1',
    email: 'a@b.com',
    firstName: 'A',
    lastName: 'B',
    orgId: 10,
    orgSlug: 'practice-org',
    orgType: 2,
    isAdmin: true,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi,
    homeUserId: 1,
    homeOrgId: 10,
    homeOrgType: 2,
    homeIsAdmin: true,
  }
}

function access(grantedKeys: FeatureKey[]): FeatureAccessResponse {
  const decisions = {} as Record<FeatureKey, FeatureDecision>
  for (const key of grantedKeys) {
    decisions[key] = { granted: true, visible: true }
  }
  return { features: grantedKeys, decisions }
}

/** Same nesting as App.tsx — this test fails if either guard is dropped. */
function renderGuarded() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/operational/triage-worklists']}>
          <Routes>
            <Route element={<RequirePhiAccess />}>
              <Route
                element={
                  <RequireAnyFeatureLayout
                    features={['financial.dashboard.practice', 'financial.dashboard.portfolio']}
                  />
                }
              >
                <Route path="/operational/triage-worklists" element={<TriageWorklistsPage />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('Triage worklists route guards', () => {
  beforeEach(() => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockFeatureAccess.mockReset()
    mockSessionQuery.mockReset()
  })

  it('denies when neither dashboard feature is granted', async () => {
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(true), impersonation: null },
      isLoading: false,
      isError: false,
    })
    mockFeatureAccess.mockReturnValue({
      data: access([]),
      isLoading: false,
      isError: false,
    })

    renderGuarded()

    expect(await screen.findByText('Access denied')).toBeInTheDocument()
    expect(screen.queryByText('Hidden Patient')).not.toBeInTheDocument()
    expect(worklistHits).toBe(0)
  })

  it('does not render patient rows when canAccessPhi is false', async () => {
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(false), impersonation: null },
      isLoading: false,
      isError: false,
    })
    mockFeatureAccess.mockReturnValue({
      data: access(['financial.dashboard.practice']),
      isLoading: false,
      isError: false,
    })

    renderGuarded()

    expect(
      await screen.findByText('Not available in this organization context'),
    ).toBeInTheDocument()
    expect(screen.queryByText('Hidden Patient')).not.toBeInTheDocument()
    expect(worklistHits).toBe(0)
  })
})
