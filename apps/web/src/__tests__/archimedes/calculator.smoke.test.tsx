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
  type ArchimedesSensitivityBundle,
  type ArchimedesSimResult,
  type ArchimedesSimulateResponse,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

const CLOSE_SENSITIVITY: ArchimedesSensitivityBundle = {
  raw: [
    {
      key: 'closeRate',
      label: 'Close rate',
      impact: 50000,
      adjusted: 10000,
      diff: 5,
    },
    {
      key: 'availNew',
      label: 'New private-pay opportunities',
      impact: 40000,
      adjusted: 40000,
      diff: 1,
    },
  ],
  adjusted: [
    {
      key: 'availNew',
      label: 'New private-pay opportunities',
      impact: 40000,
      adjusted: 40000,
      diff: 1,
    },
    {
      key: 'closeRate',
      label: 'Close rate',
      impact: 50000,
      adjusted: 10000,
      diff: 5,
    },
  ],
  tornadoPct: 10,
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
  scenarios: [
    {
      id: 'scn-alt',
      name: 'Alt path',
      color: '#2563eb',
      sim: { ...minimalSim(), cumRev: 400000, finalAnnual: 150000 },
      sensitivity: {
        ...CLOSE_SENSITIVITY,
        adjusted: [
          {
            key: 'closeRate',
            label: 'Close rate',
            impact: 40000,
            adjusted: 8000,
            diff: 5,
          },
        ],
      },
    },
  ],
  sensitivity: CLOSE_SENSITIVITY,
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

function renderCalculator() {
  archimedesMocks.getMeta.mockResolvedValue(META)
  archimedesMocks.simulate.mockResolvedValue(SIM)

  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ArchimedesCalculatorView />
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

describe('Archimedes calculator smoke', () => {
  beforeEach(() => {
    window.localStorage.removeItem('archimedes-scenario-dock-pinned')
  })

  it('renders metric cards, lever matrix, compare table, and horizon header', async () => {
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /VCP Calculator/i })).toBeInTheDocument()
    })
    expect(screen.getByText('New private')).toBeInTheDocument()
    expect(screen.getByText('Hrs used')).toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByText('Compare scenarios')).toBeInTheDocument()
    })
    const compareCard = screen
      .getByText('Compare scenarios')
      .closest('[data-slot="card"]') as HTMLElement | null
    expect(compareCard).not.toBeNull()
    expect(within(compareCard!).getByText('Final annual')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Database')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Opportunities')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Close')).toBeInTheDocument()
    expect(within(compareCard!).getByText('ATP')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Retention')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Waste')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Decline')).toBeInTheDocument()
    expect(within(compareCard!).getByText('Repurchase')).toBeInTheDocument()
    expect(screen.getByText(/Cumulative revenue · 36 mo/i)).toBeInTheDocument()
    expect(screen.getByText(/Run rate at mo 36/i)).toBeInTheDocument()
    expect(screen.getByText('Lever impact by scenario')).toBeInTheDocument()
    expect(screen.getByLabelText('Projection horizon')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '36 mo' })).toBeInTheDocument()
    // Matrix columns: Baseline + scenario
    expect(screen.getAllByText('Baseline').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Alt path').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('Close rate')).toBeInTheDocument()
    expect(screen.queryByText(/Revenue right now/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Compare all tabs')).not.toBeInTheDocument()
    expect(screen.queryByText('Top levers')).not.toBeInTheDocument()

    // Calculator keeps all levers editable in the dock
    expect(screen.getByLabelText(/New private-pay opportunities for Baseline/i)).not.toBeDisabled()
    expect(screen.getByLabelText(/Provider hours used for Baseline/i)).not.toBeDisabled()
    expect(screen.getByLabelText(/Close rate for Baseline/i)).not.toBeDisabled()
  })

  it('creates a scenario from a Baseline lever cell and re-simulates on horizon change', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with Close rate improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with Close rate improved by 10%/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText(/Close rate \+10%/i)).toBeInTheDocument()
    })

    archimedesMocks.simulate.mockClear()
    await user.click(screen.getByRole('radio', { name: '12 mo' }))

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = archimedesMocks.simulate.mock.calls.at(-1)?.[0] as { horizon?: number }
      expect(body.horizon).toBe(12)
    })
  })

  it('seeds the improved lever value and requests demand mode when creating from a Baseline cell', async () => {
    const user = userEvent.setup()
    renderCalculator()

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with New private-pay opportunities improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    archimedesMocks.simulate.mockClear()
    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with New private-pay opportunities improved by 10%/i,
      }),
    )

    const scenarioName = /New private-pay opportunities \+10%/i
    await waitFor(() => {
      expect(screen.getByText(scenarioName)).toBeInTheDocument()
    })

    // Display rounds step≥1 levers; state still carries 25 * 1.1 = 27.5.
    const demandInput = screen.getByLabelText(
      /New private-pay opportunities for New private-pay opportunities \+10%/i,
    ) as HTMLInputElement
    expect(demandInput.value).toBe('28')

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = archimedesMocks.simulate.mock.calls.at(-1)?.[0] as {
        throughputSource?: string
        scenarios?: Array<{ name: string; vals: Record<string, number> }>
      }
      expect(body.throughputSource).toBe('demand')
      const created = body.scenarios?.find((s) =>
        /New private-pay opportunities \+10%/i.test(s.name),
      )
      expect(created?.vals.availNew).toBeCloseTo(27.5, 5)
    })
  })

  it('forks from an existing scenario column and chains lever improvements', async () => {
    const user = userEvent.setup()
    archimedesMocks.getMeta.mockResolvedValue(META)
    archimedesMocks.simulate.mockImplementation(
      async (req: {
        scenarios?: Array<{ id: string; name: string; color: string; vals: Record<string, number> }>
        horizon?: number
      }) => ({
        ...SIM,
        scenarios: (req.scenarios ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          sim: { ...minimalSim(req.horizon ?? 36), cumRev: 400000, finalAnnual: 150000 },
          sensitivity: CLOSE_SENSITIVITY,
        })),
      }),
    )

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
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with Close rate improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Baseline with Close rate improved by 10%/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText(/^Close rate \+10%$/i)).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: /New scenario from Close rate \+10% with New private-pay opportunities improved by 10%/i,
        }),
      ).toBeEnabled()
    })

    archimedesMocks.simulate.mockClear()
    await user.click(
      screen.getByRole('button', {
        name: /New scenario from Close rate \+10% with New private-pay opportunities improved by 10%/i,
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByText(/Close rate \+10% \+ New private-pay opportunities \+10%/i),
      ).toBeInTheDocument()
    })

    await waitFor(() => {
      expect(archimedesMocks.simulate).toHaveBeenCalled()
      const body = archimedesMocks.simulate.mock.calls.at(-1)?.[0] as {
        scenarios?: Array<{ name: string; vals: Record<string, number> }>
      }
      const created = body.scenarios?.find((s) =>
        /Close rate \+10% \+ New private-pay opportunities \+10%/i.test(s.name),
      )
      expect(created?.vals.closeRate).toBeCloseTo(60.5, 5)
      expect(created?.vals.availNew).toBeCloseTo(27.5, 5)
    })
  })

  it('disables create when the lever is already at its bound on Baseline', async () => {
    archimedesMocks.getMeta.mockResolvedValue({
      ...META,
      defaults: { ...DEFAULT_INPUTS, closeRate: 100 },
    })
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
      expect(
        screen.getByRole('button', {
          name: /New scenario from Baseline with Close rate improved by 10%/i,
        }),
      ).toBeDisabled()
    })
  })

  it('exposes a pin toggle that starts pressed and can auto-hide the dock', async () => {
    const user = userEvent.setup()
    window.localStorage.removeItem('archimedes-scenario-dock-pinned')
    renderCalculator()

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Scenario inputs/i })).toBeInTheDocument()
    })

    const pinToggle = screen.getByRole('button', { name: /Auto-hide scenario inputs/i })
    expect(pinToggle).toHaveAttribute('aria-pressed', 'true')

    await user.click(pinToggle)

    await waitFor(() => {
      const unpinned = screen.getByRole('button', { name: /Pin scenario inputs/i })
      expect(unpinned).toHaveAttribute('aria-pressed', 'false')
    })
    expect(window.localStorage.getItem('archimedes-scenario-dock-pinned')).toBe('0')
  })
})
