import type * as ApiClientProviderModule from '@/providers/ApiClientProvider'
import { testApiBase } from '@/__tests__/test-utils'
import { ArchimedesCalculatorView } from '@/components/archimedes/ArchimedesCalculatorView'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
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
import { MemoryRouter } from 'react-router-dom'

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

const DIFF_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Very easy',
  2: 'Easy',
  3: 'Moderate',
  4: 'Hard',
  5: 'Very hard',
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
  diffLabels: { ...DIFF_LABELS },
}

const SIM: ArchimedesSimulateResponse = {
  base: minimalSim(),
  maxUtilization: { ...minimalSim(), utilNow: 1, usedHoursResolved: 160 },
  scenarios: [],
  sensitivity: {
    raw: [
      {
        key: 'closeRate',
        label: 'Close rate',
        impact: 50000,
        adjusted: 10000,
        diff: 5,
      },
    ],
    adjusted: [
      {
        key: 'closeRate',
        label: 'Close rate',
        impact: 50000,
        adjusted: 10000,
        diff: 5,
      },
    ],
    tornadoPct: 10,
  },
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
    }),
  }
})

describe('Archimedes calculator smoke', () => {
  it('renders heading, a lever label, and a KPI label', async () => {
    archimedesMocks.getMeta.mockResolvedValue(META)
    archimedesMocks.simulate.mockResolvedValue(SIM)

    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    })

    render(
      <ApiClientProvider baseUrl={testApiBase}>
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ArchimedesCalculatorView />
          </MemoryRouter>
        </QueryClientProvider>
      </ApiClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })
    expect(screen.getByText('New private')).toBeInTheDocument()
    expect(screen.getByText('Hrs used')).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Capacity used now')).toBeInTheDocument()
    })

    // Calculator keeps all levers editable (including throughput) and does not show actuals trend buttons
    expect(screen.getByLabelText(/New private-pay opportunities for Baseline/i)).not.toBeDisabled()
    expect(screen.getByLabelText(/Provider hours used for Baseline/i)).not.toBeDisabled()
    expect(screen.getByLabelText(/Close rate for Baseline/i)).not.toBeDisabled()
    expect(
      screen.queryByRole('button', { name: /View new patient trend/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /View revenue trend/i })).not.toBeInTheDocument()
  })
})
