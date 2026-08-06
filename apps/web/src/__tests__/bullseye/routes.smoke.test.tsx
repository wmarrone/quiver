import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import BullseyeRoute from '@/routes/bullseye/index'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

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
  }),
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: [] }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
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
    data: { pages: [{ items: [], nextCursor: null }], pageParams: [undefined] },
    isLoading: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
  useCdrPatient: (slug?: string) => useCdrPatientMock(slug),
}))

vi.mock('@/hooks/useBullseyeCompute', () => ({
  useBullseyePreviewQuery: () => ({
    data: null,
    isLoading: false,
    isError: false,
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
})
