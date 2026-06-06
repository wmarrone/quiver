import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import VcpCalculatorRoute from '@/routes/vcp/index'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const platformPrincipal = {
  id: 1,
  slug: 'admin-1',
  email: 'admin@example.com',
  firstName: 'Admin',
  lastName: 'User',
  orgId: 1,
  orgSlug: 'platform',
  orgType: 7,
  isAdmin: true,
  isProvider: false,
  cognitoSub: null,
  canAccessPhi: true,
  homeUserId: 1,
  homeOrgId: 1,
  homeOrgType: 7,
  homeIsAdmin: true,
}

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: vi.fn(),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: vi.fn(),
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: [] }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-theme', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}))

import { useSessionQuery } from '@/hooks/useSession'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'

function renderAt(path: string) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<ShellSelector />}>
              <Route path="/vcp" element={<VcpCalculatorRoute />} />
            </Route>
            <Route path="/admin/orgs" element={<div>Organizations list</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('ShellSelector platform refresh', () => {
  it('does not redirect /vcp while feature access is loading', () => {
    vi.mocked(useSessionQuery).mockReturnValue({
      data: { principal: platformPrincipal, impersonation: null },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useSessionQuery>)
    vi.mocked(useFeatureAccessQuery).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    } as ReturnType<typeof useFeatureAccessQuery>)

    renderAt('/vcp')

    expect(screen.queryByText('Organizations list')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /VCP Calculator/i })).not.toBeInTheDocument()
  })

  it('keeps /vcp for platform operators when vcp.calculator is enabled', () => {
    vi.mocked(useSessionQuery).mockReturnValue({
      data: { principal: platformPrincipal, impersonation: null },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useSessionQuery>)
    vi.mocked(useFeatureAccessQuery).mockReturnValue({
      data: { features: ['vcp.calculator'] },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useFeatureAccessQuery>)

    renderAt('/vcp')

    expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    expect(screen.queryByText('Organizations list')).not.toBeInTheDocument()
  })
})
