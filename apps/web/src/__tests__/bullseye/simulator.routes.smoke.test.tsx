import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import BullseyeSimulatorRoute from '@/routes/bullseye/simulator'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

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
        orgSlug: 'platform',
        orgType: 0,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 0,
        homeIsAdmin: false,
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
      features: ['bullseye.simulator'],
    },
    isLoading: false,
    isError: false,
  }),
}))

const mutate = vi.fn()
vi.mock('@/hooks/useBullseyeCompute', () => ({
  useBullseyeSimulateMutation: () => ({
    mutate,
    isPending: false,
    data: null,
  }),
  useBullseyeComputeMutation: () => ({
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
              <Route path="/bullseye/simulator" element={<BullseyeSimulatorRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('bullseye simulator routes smoke', () => {
  it('renders Bullseye Simulator at /bullseye/simulator', () => {
    renderAppAt('/bullseye/simulator')
    expect(screen.getByRole('heading', { name: /Bullseye Simulator/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Configure/i })).toBeInTheDocument()
    expect(screen.getByText(/3 rings · breakpoints 5, 10, 15 dB/i)).toBeInTheDocument()
  })
})
