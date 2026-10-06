import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import BullseyeRoute from '@/routes/bullseye/index'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const harness = vi.hoisted(() => ({
  homeOrgType: 2,
  defaultsError: false,
  chart: { rings: 4, breakpoints: [3, 6, 10, 17] as number[] },
}))

const { useCdrPatientMock } = vi.hoisted(() => ({
  useCdrPatientMock: vi.fn((slug?: string) => ({
    data: slug != null ? { measures: [], rawPayloadAccess: 'granted' as const } : null,
    isLoading: false,
    isError: false,
  })),
}))

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: {
        id: 1,
        slug: 'user-1',
        email: 'a@b.com',
        firstName: 'A',
        lastName: 'B',
        orgId: 10,
        orgSlug: 'practice',
        orgType: harness.homeOrgType,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: harness.homeOrgType,
        homeIsAdmin: true,
      },
      impersonation: null,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: [] }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useOpsScopePractices', () => ({
  useOpsScopePracticesQuery: () => ({
    data: {
      practices: [
        {
          orgId: 20,
          orgSlug: 'practice',
          name: 'Practice',
          ehrSystem: null,
          ehrPracticeId: null,
          isSelf: false,
        },
      ],
      selfOrgId: 10,
      selfOrgSlug: 'platform',
      selfName: 'Platform',
      canOwnNetworkScope: false,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: {
      features: ['bullseye.viewer'],
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatients: () => ({
    data: { items: [], page: 1, pageSize: 25, total: 0 },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCdrPatient: (slug?: string) => useCdrPatientMock(slug),
}))

vi.mock('@/hooks/useBullseyeCompute', () => ({
  useBullseyeDefaultsQuery: () => ({
    data: harness.defaultsError ? undefined : { chart: harness.chart },
    isLoading: false,
    isError: harness.defaultsError,
    isFetching: false,
  }),
  useBullseyePreviewQuery: () => ({
    data: null,
    isLoading: false,
    isError: false,
    isFetching: false,
  }),
  useBullseyeComputeMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    data: null,
    reset: vi.fn(),
  }),
}))

vi.mock('@/hooks/useArrowSpeechIndexCompute', () => ({
  useArrowSpeechIndexComputeMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
    isError: false,
    data: null,
    reset: vi.fn(),
  }),
}))

function renderAppAt(initialEntry: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route element={<ShellSelector />}>
              <Route path="/bullseye" element={<BullseyeRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('bullseye routes smoke', () => {
  beforeEach(() => {
    harness.homeOrgType = 2
    harness.defaultsError = false
    harness.chart = { rings: 4, breakpoints: [3, 6, 10, 17] }
  })

  it('renders Bullseye Viewer at /bullseye', () => {
    renderAppAt('/bullseye')
    expect(screen.getByRole('heading', { name: /Bullseye Viewer/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Compute/i })).toBeInTheDocument()
  })

  it('loads patient from ?patient= query param', async () => {
    useCdrPatientMock.mockClear()
    renderAppAt('/bullseye?patient=test-patient')
    await waitFor(() => {
      expect(useCdrPatientMock).toHaveBeenCalledWith('test-patient')
    })
  })

  it('shows the operator panel breakpoint from the defaults chart', async () => {
    harness.homeOrgType = PLATFORM_ORG_TYPE_CODE
    renderAppAt('/bullseye')
    expect(await screen.findByRole('spinbutton', { name: 'Breakpoint 4' })).toHaveValue(17)
  })

  it('shows the operator panel error and no ring inputs when defaults fail', async () => {
    harness.homeOrgType = PLATFORM_ORG_TYPE_CODE
    harness.defaultsError = true
    renderAppAt('/bullseye')
    expect(await screen.findByText('Could not load the default chart.')).toBeInTheDocument()
    expect(screen.queryByRole('spinbutton', { name: 'Rings' })).not.toBeInTheDocument()
    expect(screen.queryByRole('spinbutton', { name: /Breakpoint/ })).not.toBeInTheDocument()
  })
})
