import { VcpPlanStructureTree } from '@/components/vcp/VcpPlanStructureTree'
import type { VcpPlanDetailResponse, VcpPlanProjectResponse } from '@quiver/types'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@/hooks/useLocations', () => ({
  useLocationsList: () => ({
    data: [
      {
        id: 11,
        orgId: 1,
        name: 'Main Clinic',
        slug: 'main',
        ownerName: 'Hub Hearing',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        ownerOrgSlug: 'hub',
      },
      {
        id: 12,
        orgId: 1,
        name: 'West Clinic',
        slug: 'west',
        ownerName: 'Hub Hearing',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        ownerOrgSlug: 'hub',
      },
    ],
  }),
}))

vi.mock('@/hooks/useOperatingUnits', () => ({
  useOperatingUnitsList: () => ({
    data: [
      {
        id: 7,
        orgId: 1,
        name: 'Midwest Region',
        slug: 'midwest',
        ownerName: 'Hub Hearing',
        ownerEhrSystem: null,
        ownerEhrPracticeId: null,
        ownerOrgSlug: 'hub',
      },
    ],
  }),
}))

const PLAN: VcpPlanDetailResponse = {
  slug: 'plan_demo',
  name: 'Demo plan',
  status: 'draft',
  kind: 'calculator',
  startDate: null,
  endDate: null,
  projectionMonths: 36,
  publishedRevisionNumber: null,
  draftRevisionNumber: null,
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
      operatingUnitId: null,
      operatingUnitSlug: null,
      operatingUnitName: null,
      scopeKey: null,
      unattributed: false,
      model: {
        base: {
          closeRate: 55,
          declineRate: 10,
          atp: 4800,
          declineIsAnnual: true,
          tpaEnabled: false,
        } as never,
      },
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
        finalDB: 1100,
        utilNow: 0.8,
        finalUtil: 0.9,
        wastedNow: 4,
        revPerHourNow: 250,
        usedHoursResolved: 32,
        series: [{ DB: 1000 }],
      } as unknown as VcpPlanProjectResponse['units'][number]['sim'],
      baselineSim: {
        cumRev: 100_000,
        monthlyNow: 10_000,
        annualNow: 120_000,
        finalMonthly: 10_000,
        finalAnnual: 120_000,
        finalDB: 1000,
        utilNow: 0.8,
        finalUtil: 0.8,
        wastedNow: 4,
        revPerHourNow: 250,
        usedHoursResolved: 32,
        series: [{ DB: 1000 }],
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

    expect(screen.getByRole('row', { name: /Demo plan/i })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /Practice North/i })).toBeInTheDocument()
    const main = screen.getByRole('row', { name: /Main/i })
    expect(main).toBeInTheDocument()
    expect(within(main).getByText('Baseline')).toBeInTheDocument()
    expect(within(main).getByText('$120k')).toBeInTheDocument()
    expect(within(main).getByText('$144,000')).toBeInTheDocument()
    // Δ% is plan vs baseline (not horizon vs month-1).
    expect(within(main).getAllByText('+20%')).toHaveLength(2) // annual + $/hour
    expect(within(main).getByText('$300')).toBeInTheDocument()
    expect(within(main).getByText('90%')).toBeInTheDocument()
    expect(within(main).getByText('Growing')).toBeInTheDocument()
    expect(within(main).getByText('4')).toBeInTheDocument() // Waste
    expect(within(main).getByText('10%')).toBeInTheDocument() // Decline
    expect(within(main).getByText('55%')).toBeInTheDocument() // Close
    expect(screen.getByText('Waste')).toBeInTheDocument()
    expect(screen.getByText('Decline')).toBeInTheDocument()
    expect(screen.getByText('Close')).toBeInTheDocument()

    const north = screen.getByRole('row', { name: /Practice North/i })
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

  it('labels Trend from database trajectory, not revenue', () => {
    const projection: VcpPlanProjectResponse = {
      ...PROJECTION,
      units: [
        {
          ...PROJECTION.units[0]!,
          sim: {
            ...PROJECTION.units[0]!.sim,
            // Revenue rising…
            annualNow: 100_000,
            finalAnnual: 150_000,
            // …but active database shrinking.
            finalDB: 900,
            series: [{ DB: 1000 }] as never,
          },
        },
      ],
    }

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={PLAN}
          projection={projection}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={vi.fn(async () => PLAN)}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    const main = screen.getByRole('row', { name: /Main/i })
    expect(within(main).getByText('Shrinking')).toBeInTheDocument()
    expect(within(main).queryByText('Growing')).not.toBeInTheDocument()
  })

  it('shows positive annual Δ% when plan beats baseline even if plan declines vs month-1', () => {
    const projection: VcpPlanProjectResponse = {
      ...PROJECTION,
      units: [
        {
          ...PROJECTION.units[0]!,
          // Plan ends below its own month-1 run rate, but still above baseline.
          sim: {
            ...PROJECTION.units[0]!.sim,
            annualNow: 3_000_000,
            finalAnnual: 2_847_696,
            finalMonthly: 2_847_696 / 12,
          },
          baselineSim: {
            ...PROJECTION.units[0]!.baselineSim,
            finalAnnual: 2_700_000,
            finalMonthly: 2_700_000 / 12,
          },
        },
      ],
      planTotal: {
        ...PROJECTION.planTotal,
        annualNow: 3_000_000,
        finalAnnual: 2_847_696,
      },
      planBaseline: {
        ...PROJECTION.planBaseline,
        finalAnnual: 2_700_000,
      },
    }

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={PLAN}
          projection={projection}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={vi.fn(async () => PLAN)}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    const main = screen.getByRole('row', { name: /Main/i })
    expect(within(main).getByText('$2,847,696')).toBeInTheDocument()
    // (2847696 - 2700000) / 2700000 ≈ +5.5% → rounds to +5% (annual + $/hour)
    expect(within(main).getAllByText('+5%').length).toBeGreaterThanOrEqual(1)
    expect(within(main).queryByText('−3%')).not.toBeInTheDocument()
  })

  it('preserves practice binding when editing an org-bound unit', async () => {
    const user = userEvent.setup()
    const onPatchUnit = vi.fn(async () => PLAN)
    const orgBoundPlan: VcpPlanDetailResponse = {
      ...PLAN,
      units: [
        {
          ...PLAN.units[0]!,
          targetOrgId: 1,
          targetOrgSlug: 'hub',
          targetOrgName: 'Hub Hearing',
          scopeKey: 'org:1',
        },
      ],
    }

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={orgBoundPlan}
          projection={PROJECTION}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={vi.fn(async () => PLAN)}
          onPatchUnit={onPatchUnit}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: /Edit binding for Main/i }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Edit binding' })).toBeInTheDocument()
    const bindKind = within(dialog).getByRole('combobox', { name: 'Bind to' })
    expect(bindKind).toHaveTextContent('Practice')
    await user.click(bindKind)
    const practiceOption = await screen.findByRole('option', { name: 'Practice' })
    expect(practiceOption).toBeInTheDocument()
    await user.click(practiceOption)
    await user.click(within(dialog).getByRole('button', { name: 'Save binding' }))

    expect(onPatchUnit).toHaveBeenCalledWith('main', {
      targetOrgId: 1,
      locationId: null,
      operatingUnitId: null,
      unattributed: false,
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

  it('confirms before removing a group that has sites under it', async () => {
    const user = userEvent.setup()
    const onDeleteGroup = vi.fn()

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={PLAN}
          projection={PROJECTION}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={vi.fn(async () => PLAN)}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={onDeleteGroup}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Remove group Practice North' }))
    expect(onDeleteGroup).not.toHaveBeenCalled()
    const dialog = screen.getByRole('alertdialog')
    expect(
      within(dialog).getByRole('heading', { name: 'Remove Practice North?' }),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(/the 1 site under it/)).toBeInTheDocument()
    expect(within(dialog).getByText(/stop contributing to totals/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(onDeleteGroup).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Remove group Practice North' }))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove group' }),
    )
    expect(onDeleteGroup).toHaveBeenCalledTimes(1)
    expect(onDeleteGroup).toHaveBeenCalledWith('north')
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })
  })

  it('keeps the remove dialog open and shows the error when delete fails', async () => {
    const user = userEvent.setup()
    const onDeleteGroup = vi.fn(async () => {
      throw new Error('This plan is frozen.')
    })

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={PLAN}
          projection={PROJECTION}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={vi.fn(async () => PLAN)}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={onDeleteGroup}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Remove group Practice North' }))
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove group' }),
    )

    expect(onDeleteGroup).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('This plan is frozen.')
    })
    expect(screen.getByRole('alertdialog', { name: 'Remove Practice North?' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove group' })).toBeEnabled()
  })

  it('removes an empty group without a confirmation dialog', async () => {
    const user = userEvent.setup()
    const onDeleteGroup = vi.fn()
    const plan = {
      ...PLAN,
      groups: [
        ...PLAN.groups,
        {
          slug: 'south',
          name: 'South',
          parentGroupSlug: null,
          sortOrder: 1,
          createdAt: PLAN.groups[0]!.createdAt,
          updatedAt: PLAN.groups[0]!.updatedAt,
        },
      ],
    }

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={plan}
          projection={PROJECTION}
          onCreateGroup={vi.fn(async () => plan)}
          onCreateUnit={vi.fn(async () => plan)}
          onPatchUnit={vi.fn(async () => plan)}
          onDeleteGroup={onDeleteGroup}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Remove group South' }))
    expect(onDeleteGroup).toHaveBeenCalledWith('south')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('names a from-actuals site after the location it binds', async () => {
    const user = userEvent.setup()
    const onCreateUnit = vi.fn(async () => PLAN)
    const onRefreshFromActuals = vi.fn(async () => PLAN)
    const plannerPlan: VcpPlanDetailResponse = { ...PLAN, kind: 'planner' }

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={plannerPlan}
          projection={PROJECTION}
          onCreateGroup={vi.fn(async () => PLAN)}
          onCreateUnit={onCreateUnit}
          onRefreshFromActuals={onRefreshFromActuals}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    const north = screen.getByRole('row', { name: /Practice North/i })
    await user.click(within(north).getByRole('button', { name: 'Add site' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('combobox', { name: 'Bind to' }))
    await user.click(await screen.findByRole('option', { name: 'Location' }))
    expect(within(dialog).queryByLabelText('Site label')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('combobox', { name: 'Location' }))
    await user.click(await screen.findByRole('option', { name: 'Main Clinic' }))
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))

    expect(onCreateUnit).toHaveBeenCalledWith({
      label: 'Main Clinic',
      groupSlug: 'north',
      targetOrgId: 1,
      locationId: 11,
      operatingUnitId: null,
    })
    expect(onRefreshFromActuals).toHaveBeenCalledTimes(1)
    expect(onRefreshFromActuals.mock.invocationCallOrder[0]).toBeGreaterThan(
      onCreateUnit.mock.invocationCallOrder[0]!,
    )
  })

  it('adds a practice group and a site for each location on a from-actuals plan', async () => {
    const user = userEvent.setup()
    const onCreateUnit = vi.fn(async () => PLAN)
    const onRefreshFromActuals = vi.fn(async () => PLAN)
    const plannerPlan: VcpPlanDetailResponse = { ...PLAN, kind: 'planner' }
    const withPracticeGroup: VcpPlanDetailResponse = {
      ...plannerPlan,
      groups: [
        ...plannerPlan.groups,
        {
          slug: 'hub',
          name: 'Hub Hearing',
          parentGroupSlug: 'north',
          sortOrder: 1,
          createdAt: plannerPlan.groups[0]!.createdAt,
          updatedAt: plannerPlan.groups[0]!.updatedAt,
        },
      ],
    }
    const onCreateGroup = vi.fn(async () => withPracticeGroup)

    render(
      <MemoryRouter>
        <VcpPlanStructureTree
          plan={plannerPlan}
          projection={PROJECTION}
          onCreateGroup={onCreateGroup}
          onCreateUnit={onCreateUnit}
          onRefreshFromActuals={onRefreshFromActuals}
          onPatchUnit={vi.fn(async () => PLAN)}
          onDeleteGroup={vi.fn()}
          onDeleteUnit={vi.fn()}
        />
      </MemoryRouter>,
    )

    const north = screen.getByRole('row', { name: /Practice North/i })
    await user.click(within(north).getByRole('button', { name: 'Add site' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('combobox', { name: 'Bind to' }))
    await user.click(await screen.findByRole('option', { name: 'Practice' }))
    expect(within(dialog).getByText('Hub Hearing')).toBeInTheDocument()
    expect(within(dialog).queryByLabelText('Site label')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))

    expect(onCreateGroup).toHaveBeenCalledWith({
      name: 'Hub Hearing',
      parentGroupSlug: 'north',
    })
    expect(onCreateUnit).toHaveBeenCalledTimes(2)
    expect(onCreateUnit).toHaveBeenNthCalledWith(1, {
      label: 'Main Clinic',
      groupSlug: 'hub',
      targetOrgId: 1,
      locationId: 11,
      operatingUnitId: null,
    })
    expect(onCreateUnit).toHaveBeenNthCalledWith(2, {
      label: 'West Clinic',
      groupSlug: 'hub',
      targetOrgId: 1,
      locationId: 12,
      operatingUnitId: null,
    })
    expect(onRefreshFromActuals).toHaveBeenCalledTimes(1)
    expect(onRefreshFromActuals.mock.invocationCallOrder[0]).toBeGreaterThan(
      onCreateUnit.mock.invocationCallOrder[1]!,
    )
  })
})
