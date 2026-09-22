import { testApiBase } from '@/__tests__/test-utils'
import { TriageWorklistsPage } from '@/components/operational/TriageWorklistsPage'
import { formatDate } from '@/lib/format'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName, mockOrgContext } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(),
  mockOrgContext: vi.fn(() => ({ xOrgContext: undefined })),
}))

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

type WorklistHit = { view: string; kind: string | null; page: string | null }

const worklistHits: WorklistHit[] = []

const emptyWorklist = (view: string, kind: string) => ({
  view,
  kind,
  items: [],
  page: 1,
  pageSize: 25,
  total: 0,
})

const populatedWorklist = {
  view: 'practice',
  kind: 'undelivered-devices',
  items: [
    {
      slug: 'line-1',
      patientDisplayName: 'Pat Example',
      locationName: 'Main Clinic',
      amountCents: '25000',
      sunoUrl: 'https://app.suno.tech/patients/1',
    },
  ],
  page: 1,
  pageSize: 25,
  total: 1,
}

const server = setupServer(
  http.get(`${testApiBase}/api/financial/:view/worklist`, ({ request, params }) => {
    const url = new URL(request.url)
    const view = String(params.view)
    worklistHits.push({
      view,
      kind: url.searchParams.get('kind'),
      page: url.searchParams.get('page'),
    })
    if (url.searchParams.get('kind') === 'stuck-appointments') {
      if (url.searchParams.get('page') === '2') {
        return HttpResponse.json(emptyWorklist(view, 'stuck-appointments'))
      }
      return HttpResponse.json({
        view,
        kind: 'stuck-appointments',
        items: [
          {
            slug: 'visit-1',
            patientDisplayName: 'Ada Overnight',
            locationName: 'Main Clinic',
            amountCents: '10000',
            visitStatus: 'confirmed',
            scheduledAt: '2026-09-10T15:00:00.000Z',
            appointmentTypeName: 'Hearing aid fitting',
            sunoUrl: 'https://app.suno.tech/appointments/1',
          },
          {
            slug: 'visit-2',
            patientDisplayName: 'Ben Lakeside',
            locationName: 'Lakeside',
            amountCents: '5000',
            visitStatus: 'arrived',
            scheduledAt: '2026-09-12T15:00:00.000Z',
            appointmentTypeName: 'Follow-up',
            sunoUrl: null,
          },
        ],
        page: 1,
        pageSize: 25,
        total: 2,
      })
    }
    if (url.searchParams.get('kind') === 'missing-serial') {
      return HttpResponse.json({ error: 'failed' }, { status: 500 })
    }
    return HttpResponse.json({
      ...populatedWorklist,
      view,
      kind: url.searchParams.get('kind') ?? 'undelivered-devices',
    })
  }),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  worklistHits.length = 0
})
afterAll(() => server.close())

function renderPage(initialEntry = '/operational/triage-worklists') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  function Tree({ children }: { children: ReactNode }) {
    return (
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/operational/triage-worklists" element={children} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>
    )
  }
  return render(<TriageWorklistsPage />, { wrapper: Tree })
}

function principal(orgType: number, orgSlug: string) {
  return {
    id: 1,
    slug: 'user-1',
    email: 'a@b.com',
    firstName: 'A',
    lastName: 'B',
    orgId: 10,
    orgSlug,
    orgType,
    isAdmin: true,
    isProvider: false,
    cognitoSub: null,
    canAccessPhi: true,
    homeUserId: 1,
    homeOrgId: 10,
    homeOrgType: orgType,
    homeIsAdmin: true,
  }
}

describe('Triage worklists page', () => {
  it('loads practice worklist rows', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(2, 'practice-org'), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderPage()

    expect(await screen.findByRole('heading', { name: /Triage worklists/i })).toBeInTheDocument()
    expect(await screen.findByText('Pat Example')).toBeInTheDocument()
    await waitFor(() => {
      expect(worklistHits[0]?.view).toBe('practice')
      expect(worklistHits[0]?.kind).toBe('undelivered-devices')
    })
  })

  it('calls the portfolio worklist API from the portfolio shell', async () => {
    mockActiveOrgName.mockReturnValue('Network Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(1, 'network-org'), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderPage()

    expect(await screen.findByRole('heading', { name: /Triage worklists/i })).toBeInTheDocument()
    await waitFor(() => {
      expect(worklistHits[0]?.view).toBe('portfolio')
    })
  })

  it('shows the scheduled day and filters stuck appointments', async () => {
    const user = userEvent.setup()
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(2, 'practice-org'), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderPage()

    expect(await screen.findByText('Pat Example')).toBeInTheDocument()
    await user.click(screen.getByRole('tab', { name: 'Stuck appointments' }))
    expect(await screen.findByText('Ada Overnight')).toBeInTheDocument()
    expect(screen.getByText('Ben Lakeside')).toBeInTheDocument()
    expect(screen.getByText('Hearing aid fitting')).toBeInTheDocument()
    expect(screen.getByText('Follow-up')).toBeInTheDocument()
    const scheduledDay = (iso: string) =>
      formatDate(iso, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    expect(screen.getByText(scheduledDay('2026-09-10T15:00:00.000Z'))).toBeInTheDocument()
    expect(screen.getByText(scheduledDay('2026-09-12T15:00:00.000Z'))).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search Stuck appointments'), 'Lakeside')
    expect(screen.getByText('Ben Lakeside')).toBeInTheDocument()
    expect(screen.queryByText('Ada Overnight')).not.toBeInTheDocument()
    await waitFor(() => {
      expect(worklistHits.some((hit) => hit.kind === 'stuck-appointments')).toBe(true)
    })
  })

  it('reads kind and page from the query string', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(2, 'practice-org'), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderPage('/operational/triage-worklists?kind=stuck-appointments&page=2')

    expect(await screen.findByText('Nothing in this worklist.')).toBeInTheDocument()
    await waitFor(() => {
      expect(worklistHits[0]).toEqual({
        view: 'practice',
        kind: 'stuck-appointments',
        page: '2',
      })
    })
  })

  it('shows an error when the worklist fails to load', async () => {
    mockActiveOrgName.mockReturnValue('Practice Org')
    mockSessionQuery.mockReturnValue({
      data: { principal: principal(2, 'practice-org'), impersonation: null },
      isLoading: false,
      isError: false,
    })

    renderPage('/operational/triage-worklists?kind=missing-serial')

    expect(await screen.findByText('Could not load worklist')).toBeInTheDocument()
    expect(screen.getByText('Patient rows failed to load.')).toBeInTheDocument()
  })
})
