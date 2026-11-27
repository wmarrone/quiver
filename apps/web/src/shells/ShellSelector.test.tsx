import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import VcpCalculatorRoute from '@/routes/vcp/index'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesMetaResponse,
  type ArchimedesMonthPoint,
  type ArchimedesSimResult,
  type ArchimedesSimulateResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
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

const mockMyOrgsData = vi.hoisted(() => ({
  orgs: [] as Array<{
    orgId: number
    orgSlug: string
    orgName: string
    orgType: number
    isPracticeGroup: boolean
    isAdmin: boolean
    isProvider: boolean
    ehrSystem: number | null
    ehrPracticeId: string | null
  }>,
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: mockMyOrgsData.orgs }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-theme', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}))

const DEFAULT_INPUTS: ArchimedesInputs = {
  availNew: 25,
  availableHours: 160,
  usedHours: 120,
  closeRate: 55,
  atp: 4800,
  repurchaseRate: 1.2,
  declineRate: 10,
  timeNewHelped: 180,
  timeNewNotHelped: 60,
  timeOnExisting: 45,
  activeDatabase: 1000,
  declineIsAnnual: true,
  tpaEnabled: true,
  tpaNew: 12,
  tpaCloseRate: 80,
  tpaFitFee: 650,
  tpaAddlRevenue: 150,
  tpaTimeHelped: 120,
}

const DEFAULT_DIFFICULTY: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
  availNew: 1,
  availableHours: 4,
  closeRate: 5,
  atp: 3,
  tpaNew: 2,
  tpaCloseRate: 5,
  tpaFitFee: 4,
  tpaAddlRevenue: 3,
  tpaTimeHelped: 2,
  repurchaseRate: 4,
  declineRate: 3,
  timeNewHelped: 3,
  timeNewNotHelped: 2,
  timeOnExisting: 2,
  activeDatabase: 5,
}

function emptyMonth(month: number): ArchimedesMonthPoint {
  return {
    month,
    DB: 1000,
    revenue: 10000,
    cumRev: month * 10000,
    revPriv: 8000,
    revTpa: 2000,
    newBuyers: 10,
    fitsTpa: 5,
    buyersPriv: 8,
    repurchasers: 2,
    haidPriv: 9,
    haidTpa: 6,
    wasted: 0,
    wastedPriv: 0,
    wastedTpa: 0,
    util: 0.75,
  }
}

function minimalSim(horizon = 36): ArchimedesSimResult {
  return {
    series: Array.from({ length: horizon }, (_, i) => emptyMonth(i + 1)),
    cumRev: 360000,
    monthlyNow: 10000,
    annualNow: 120000,
    finalMonthly: 11000,
    finalAnnual: 132000,
    finalDB: 1100,
    utilNow: 0.75,
    finalUtil: 0.8,
    wastedNow: 0,
    totalWasted: 0,
    wastedPrivNow: 0,
    wastedTpaNow: 0,
    haidPrivNow: 0,
    haidTpaNow: 0,
    haidPrivFinal: 0,
    haidTpaFinal: 0,
    revPerHourNow: 75,
    tpaRevShareNow: 0.2,
    availNewResolved: 25,
    tpaNewResolved: 12,
    usedHoursResolved: 120,
  }
}

const META: ArchimedesMetaResponse = {
  levers: [...ARCHIMEDES_LEVER_DEFINITIONS],
  groups: ARCHIMEDES_LEVER_GROUPS,
  defaults: { ...DEFAULT_INPUTS },
  defaultDifficulty: { ...DEFAULT_DIFFICULTY },
  diffLabels: {
    1: 'Very easy',
    2: 'Easy',
    3: 'Moderate',
    4: 'Hard',
    5: 'Very hard',
  },
}

const SIM: ArchimedesSimulateResponse = {
  base: minimalSim(),
  maxUtilization: { ...minimalSim(), utilNow: 1, usedHoursResolved: 160 },
  scenarios: [],
  sensitivity: null,
  difficulty: { ...DEFAULT_DIFFICULTY },
}

const archimedesMocks = vi.hoisted(() => ({
  getMeta: vi.fn(),
  simulate: vi.fn(),
}))

vi.mock('@/providers/ApiClientProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClientProviderModule>()
  return {
    ...actual,
    useApiClient: () => ({
      archimedes: {
        getMeta: archimedesMocks.getMeta,
        simulate: archimedesMocks.simulate,
      },
      assistantGrant: {
        get: vi.fn().mockResolvedValue({ enabled: false }),
        disconnect: vi.fn(),
      },
      auth: {
        logout: vi.fn(),
        currentSession: vi.fn().mockResolvedValue({
          principal: platformPrincipal,
          impersonation: null,
        }),
      },
      opsScope: {
        listPractices: vi.fn().mockResolvedValue({
          practices: [],
          selfOrgId: 1,
          selfOrgSlug: 'platform',
          selfName: 'Platform',
          canOwnNetworkScope: false,
          operationalScopeOrgCount: 0,
        }),
      },
    }),
  }
})

import { useSessionQuery } from '@/hooks/useSession'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'

function renderAt(path: string) {
  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.simulate.mockResolvedValue(SIM)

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

  it('keeps /vcp for platform operators when vcp.calculator is enabled', async () => {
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

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^VCP Calculator$/i })).toBeInTheDocument()
    })
    expect(screen.queryByText('Organizations list')).not.toBeInTheDocument()
  })

  it('QVR-261-AC9: shows Manager/Provider/Manager · Provider/PCC on practice groups and Admin/User on regular Networks in the org switcher', async () => {
    const customerPrincipal = {
      id: 2,
      slug: 'u-2',
      email: 'u2@example.com',
      firstName: 'Jordan',
      lastName: 'Clinician',
      orgId: 10,
      orgSlug: 'pg-mgr',
      orgType: 1,
      isPracticeGroup: true,
      isAdmin: true,
      isProvider: false,
      cognitoSub: null,
      canAccessPhi: true,
      homeUserId: 2,
      homeOrgId: 10,
      homeOrgType: 1,
      homeIsAdmin: true,
    }
    mockMyOrgsData.orgs = [
      {
        orgId: 10,
        orgSlug: 'pg-mgr',
        orgName: 'PG Manager Org',
        orgType: 1,
        isPracticeGroup: true,
        isAdmin: true,
        isProvider: false,
        ehrSystem: null,
        ehrPracticeId: null,
      },
      {
        orgId: 11,
        orgSlug: 'pg-prov',
        orgName: 'PG Provider Org',
        orgType: 1,
        isPracticeGroup: true,
        isAdmin: false,
        isProvider: true,
        ehrSystem: null,
        ehrPracticeId: null,
      },
      {
        orgId: 12,
        orgSlug: 'pg-both',
        orgName: 'PG Both Org',
        orgType: 1,
        isPracticeGroup: true,
        isAdmin: true,
        isProvider: true,
        ehrSystem: null,
        ehrPracticeId: null,
      },
      {
        orgId: 13,
        orgSlug: 'pg-pcc',
        orgName: 'PG PCC Org',
        orgType: 1,
        isPracticeGroup: true,
        isAdmin: false,
        isProvider: false,
        ehrSystem: null,
        ehrPracticeId: null,
      },
      {
        orgId: 14,
        orgSlug: 'net-admin',
        orgName: 'Net Admin Org',
        orgType: 1,
        isPracticeGroup: false,
        isAdmin: true,
        isProvider: false,
        ehrSystem: null,
        ehrPracticeId: null,
      },
      {
        orgId: 15,
        orgSlug: 'net-user',
        orgName: 'Net User Org',
        orgType: 1,
        isPracticeGroup: false,
        isAdmin: false,
        isProvider: false,
        ehrSystem: null,
        ehrPracticeId: null,
      },
    ]
    vi.mocked(useSessionQuery).mockReturnValue({
      data: { principal: customerPrincipal, impersonation: null },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useSessionQuery>)
    vi.mocked(useFeatureAccessQuery).mockReturnValue({
      data: { features: ['vcp.calculator'] },
      isLoading: false,
      isError: false,
    } as ReturnType<typeof useFeatureAccessQuery>)

    const { default: userEvent } = await import('@testing-library/user-event')
    const user = userEvent.setup()
    renderAt('/vcp')

    // Open the account menu containing the org switcher
    const userTrigger = await screen.findByRole('button', { name: /Jordan Clinician/i })
    await user.click(userTrigger)

    expect(await screen.findByText('Network · Manager')).toBeInTheDocument()
    expect(screen.getByText('Network · Provider')).toBeInTheDocument()
    expect(screen.getByText('Network · Manager · Provider')).toBeInTheDocument()
    expect(screen.getByText('Network · PCC')).toBeInTheDocument()
    expect(screen.getByText('Network · Admin')).toBeInTheDocument()
    expect(screen.getByText('Network · User')).toBeInTheDocument()

    mockMyOrgsData.orgs = []
  })
})
