import { testApiBase } from '@/__tests__/test-utils'
import { OpportunityVisitsPage } from '@/components/financial/OpportunityVisitsPage'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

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

let hits = 0

const server = setupServer(
  http.get(`${testApiBase}/api/financial/practice/opportunity-visits`, () => {
    hits += 1
    return HttpResponse.json({
      view: 'practice',
      items: [
        {
          slug: 'vis-1',
          ehrId: 'APT-44',
          patientSlug: 'pat-1',
          patientDisplayName: 'Ada Lovelace',
          locationSlug: 'main',
          locationName: 'Main Clinic',
          unattributed: false,
          scheduledAt: '2026-09-20T15:00:00.000Z',
          visitStatus: 'confirmed',
          appointmentTypeName: 'Hearing Test',
          amountCents: '0',
          sunoUrl: null,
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
  hits = 0
})
afterAll(() => server.close())

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/financial/practice/opportunity-visits']}>
          <Routes>
            <Route
              path="/financial/practice/opportunity-visits"
              element={<OpportunityVisitsPage view="practice" />}
            />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('opportunity visits page', () => {
  it('loads remaining appointments via the financial client and never shows the visit slug', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockFeatureAccess.mockReturnValue({
      data: { features: ['cdr.clinical-review.read'], decisions: {} },
      isLoading: false,
    })
    mockSessionQuery.mockReturnValue({
      data: {
        principal: {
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
          canAccessPhi: true,
          homeUserId: 1,
          homeOrgId: 10,
          homeOrgType: 2,
          homeIsAdmin: true,
        },
        impersonation: null,
      },
      isLoading: false,
      isError: false,
    })

    renderPage()

    expect(await screen.findByRole('heading', { name: /Opportunity appointments/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Ada Lovelace')).toBeInTheDocument()
    })
    expect(screen.getByText('APT-44')).toBeInTheDocument()
    expect(screen.getByText('Hearing Test')).toBeInTheDocument()
    expect(screen.queryByText('vis-1')).not.toBeInTheDocument()
    expect(hits).toBe(1)
  })
})
