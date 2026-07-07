import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import ArrowSpeechIndexRoute from '@/routes/arrow-speech-index/index'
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
      features: ['arrow-speech-index.viewer'],
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatients: () => ({ data: { items: [] }, isLoading: false, isError: false }),
  useCdrPatient: (slug?: string) => useCdrPatientMock(slug),
}))

vi.mock('@/hooks/useArrowSpeechIndexCompute', () => ({
  useArrowSpeechIndexPreviewQuery: () => ({
    data: null,
    isLoading: false,
    isError: false,
  }),
  useArrowSpeechIndexComputeMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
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
              <Route path="/arrow-speech-index" element={<ArrowSpeechIndexRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('arrow speech index routes smoke', () => {
  it('renders Arrow Speech Index at /arrow-speech-index', () => {
    renderAppAt('/arrow-speech-index')
    expect(screen.getByRole('heading', { name: /Arrow Speech Index/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Compute scores/i })).toBeInTheDocument()
  })

  it('loads patient from ?patient= query param', async () => {
    useCdrPatientMock.mockClear()
    renderAppAt('/arrow-speech-index?patient=test-patient')
    await waitFor(() => {
      expect(useCdrPatientMock).toHaveBeenCalledWith('test-patient')
    })
  })
})
