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
const defaultsChart = vi.hoisted(() => ({
  current: { rings: 3, breakpoints: [5, 10, 15] as number[], isError: false },
}))

vi.mock('@/hooks/useBullseyeCompute', () => ({
  useBullseyeDefaultsQuery: () => ({
    data: defaultsChart.current.isError ? undefined : { chart: defaultsChart.current },
    isLoading: false,
    isError: defaultsChart.current.isError,
    isFetching: false,
  }),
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
  it('renders Bullseye Simulator at /bullseye/simulator', async () => {
    defaultsChart.current = { rings: 3, breakpoints: [5, 10, 15], isError: false }
    renderAppAt('/bullseye/simulator')
    expect(screen.getByRole('heading', { name: /Bullseye Simulator/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Configure/i })).toBeInTheDocument()
    expect(await screen.findByText(/3 rings · breakpoints 5, 10, 15 dB/i)).toBeInTheDocument()
  })

  it('renders a non-fallback chart from the defaults query', async () => {
    defaultsChart.current = { rings: 4, breakpoints: [3, 6, 10, 17], isError: false }
    renderAppAt('/bullseye/simulator')
    expect(await screen.findByText(/4 rings · breakpoints 3, 6, 10, 17 dB/i)).toBeInTheDocument()
  })

  it('shows an error when the defaults request fails', async () => {
    defaultsChart.current = { rings: 3, breakpoints: [5, 10, 15], isError: true }
    renderAppAt('/bullseye/simulator')
    expect(await screen.findByText('Could not load the default chart.')).toBeInTheDocument()
    expect(screen.queryByText(/rings · breakpoints/i)).not.toBeInTheDocument()
  })
})
