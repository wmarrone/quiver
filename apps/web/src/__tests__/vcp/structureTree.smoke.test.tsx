import { VcpPlanStructureTree } from '@/components/vcp/VcpPlanStructureTree'
import type { VcpPlanDetailResponse, VcpPlanProjectResponse } from '@quiver/types'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'

const PLAN: VcpPlanDetailResponse = {
  slug: 'plan_demo',
  name: 'Demo plan',
  status: 'draft',
  kind: 'calculator',
  startDate: null,
  endDate: null,
  projectionMonths: 36,
  defaultModel: null,
  notes: null,
  groups: [
    {
      slug: 'north',
      name: 'Practice North',
      parentGroupSlug: null,
      sortOrder: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  units: [
    {
      slug: 'main',
      label: 'Main',
      groupSlug: 'north',
      targetOrgId: null,
      targetOrgSlug: null,
      targetOrgName: null,
      locationId: null,
      locationSlug: null,
      locationName: null,
      scopeKey: null,
      model: { base: {} as never },
      sortOrder: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
}

const PROJECTION: VcpPlanProjectResponse = {
  projectionMonths: 36,
  tornadoPct: 10,
  units: [
    {
      unitSlug: 'main',
      label: 'Main',
      groupSlug: 'north',
      sim: {
        cumRev: 120_000,
        monthlyNow: 10_000,
        annualNow: 120_000,
        finalMonthly: 12_000,
        finalAnnual: 144_000,
        revPerHourNow: 250,
        series: [],
      } as unknown as VcpPlanProjectResponse['units'][number]['sim'],
      baselineSim: {
        cumRev: 100_000,
        monthlyNow: 10_000,
        annualNow: 120_000,
        finalMonthly: 10_000,
        finalAnnual: 120_000,
        revPerHourNow: 250,
        series: [],
      } as unknown as VcpPlanProjectResponse['units'][number]['sim'],
      topLevers: [
        {
          key: 'closeRate',
          label: 'Close rate',
          impact: 15_000,
          adjusted: 3_000,
          diff: 5,
        },
      ],
    },
  ],
  groupSubtotals: [
    {
      groupSlug: 'north',
      name: 'Practice North',
      cumRev: 120_000,
      monthlyNow: 10_000,
      annualNow: 120_000,
      finalMonthly: 12_000,
      finalAnnual: 144_000,
      unitCount: 1,
    },
  ],
  planTotal: {
    cumRev: 120_000,
    monthlyNow: 10_000,
    annualNow: 120_000,
    finalMonthly: 12_000,
    finalAnnual: 144_000,
    unitCount: 1,
  },
  planBaseline: {
    cumRev: 100_000,
    monthlyNow: 10_000,
    annualNow: 120_000,
    finalMonthly: 10_000,
    finalAnnual: 120_000,
  },
  planTopLevers: [
    {
      key: 'closeRate',
      label: 'Close rate',
      impact: 15_000,
      adjusted: 3_000,
      diff: 5,
    },
  ],
}

describe('VcpPlanStructureTree smoke', () => {
  it('renders nested group/unit with projection metrics and adds a site via modal', async () => {
    const user = userEvent.setup()
    const onCreateUnit = vi.fn(async () => PLAN)
    const onCreateGroup = vi.fn(async () => PLAN)

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={PLAN}
          projection={PROJECTION}
          onCreateGroup={onCreateGroup}
          onCreateUnit={onCreateUnit}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByRole('treeitem', { name: /Demo plan/i })).toBeInTheDocument()
    expect(screen.getByRole('treeitem', { name: /Practice North/i })).toBeInTheDocument()
    const main = screen.getByRole('treeitem', { name: /Main/i })
    expect(main).toBeInTheDocument()
    expect(within(main).getByText('Baseline')).toBeInTheDocument()
    expect(within(main).getByText('$120k')).toBeInTheDocument()
    expect(within(main).getByText('$250')).toBeInTheDocument()
    expect(within(main).getByText('Growing')).toBeInTheDocument()

    const north = screen.getByRole('treeitem', { name: /Practice North/i })
    await user.click(within(north).getByRole('button', { name: 'Add site' }))

    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Add site' })).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Site label'), 'West')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))

    expect(onCreateUnit).toHaveBeenCalledWith({
      label: 'West',
      groupSlug: 'north',
    })
  })

  it('shows a scenario dropdown and patches activeScenarioId when changed', async () => {
    const user = userEvent.setup()
    const onPatchUnit = vi.fn(async () => PLAN)
    const planWithScenarios: VcpPlanDetailResponse = {
      ...PLAN,
      units: [
        {
          ...PLAN.units[0]!,
          model: {
            base: {} as never,
            activeScenarioId: 'goal',
            scenarios: [
              { id: 'goal', name: 'Goal', color: '#2563eb', vals: {} },
              { id: 'stretch', name: 'Stretch', color: '#16a34a', vals: {} },
            ],
          },
        },
      ],
    }

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={planWithScenarios}
          projection={PROJECTION}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={vi.fn(async () => PLAN)}
          onPatchUnit={onPatchUnit}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    const trigger = screen.getByRole('combobox', { name: /Scenario for Main/i })
    expect(trigger).toHaveTextContent('Goal')
    await user.click(trigger)
    await user.click(screen.getByRole('option', { name: 'Stretch' }))

    expect(onPatchUnit).toHaveBeenCalledWith(
      'main',
      expect.objectContaining({
        model: expect.objectContaining({ activeScenarioId: 'stretch' }),
      }),
    )
  })
})
