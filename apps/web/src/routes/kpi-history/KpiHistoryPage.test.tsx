import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { KpiHistoryTreeResponse } from '@quiver/types'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import KpiHistoryRoute from '@/routes/kpi-history'
import { monthsCoveringEarliest } from '@/routes/kpi-history/horizon'

function node(
  id: string,
  name: string,
  kind: KpiHistoryTreeResponse['nodes'][number]['kind'],
  parentId: string | null,
): KpiHistoryTreeResponse['nodes'][number] {
  const slug = id.includes(':') ? id.slice(id.indexOf(':') + 1) : null
  return { id, kind, name, slug, parentId, inactive: false }
}

const pageState = vi.hoisted((): { org: string; tree: KpiHistoryTreeResponse } => ({
  org: 'north',
  tree: {
    nodes: [node('practice:north', 'North', 'practice', null)],
    defaultSelection: ['practice:north'],
  },
}))

const history = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    vcp: {
      getKpiHistoryTree: () => Promise.resolve(pageState.tree),
      getKpiHistory: (...args: unknown[]) => history(...args),
    },
  }),
}))

vi.mock('@/hooks/useOrgContext', () => ({
  useAdminOrgContext: () => ({ xOrgContext: pageState.org }),
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <KpiHistoryRoute />
      </QueryClientProvider>,
    ),
  }
}

async function chooseSelect(name: string, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name }))
  await userEvent.click(await screen.findByRole('option', { name: option }))
}

async function openScope() {
  await userEvent.click(await screen.findByRole('button', { name: 'Scope' }))
}

describe('KPI history page', () => {
  beforeEach(() => {
    pageState.org = 'north'
    pageState.tree = {
      nodes: [node('practice:north', 'North', 'practice', null)],
      defaultSelection: ['practice:north'],
    }
    history.mockReset()
    history.mockImplementation((query: { includeBreakdown?: boolean }) => {
      const scope = {
        kind: 'practice' as const,
        nodeId: 'practice:north',
        slug: 'north',
        label: 'North',
        earliestMonth: '2026-01',
        values: { 'vcp.hours-available': [{ value: 3 }] },
        yoy: {},
      }
      if (query.includeBreakdown) {
        return Promise.resolve({
          months: ['2026-01'],
          scope,
          breakdown: [
            {
              kind: 'location',
              nodeId: 'loc:main',
              slug: 'main',
              label: 'Main',
              earliestMonth: '2026-01',
              values: { 'vcp.hours-available': [{ value: 1 }] },
              yoy: {},
            },
          ],
        })
      }
      return Promise.resolve({ months: ['2026-01'], scope })
    })
  })

  it('renders a practice with no operating units and the By KPI breakdown', async () => {
    renderPage()
    expect(await screen.findByRole('button', { name: 'Scope' })).toBeInTheDocument()
    await openScope()
    expect(screen.getByRole('checkbox', { name: 'North' })).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Downtown' })).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'By KPI' })).not.toBeInTheDocument()
    expect(
      await screen.findByRole('table', { name: 'KPI history: Provider hours available' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Provider hours available' })).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'KPI history: Provider hours available' })
    expect(within(table).getByText('North')).toHaveClass('font-semibold')
    expect(within(table).getByText('Main').parentElement).toHaveStyle({ paddingLeft: '1.25rem' })
    expect(screen.queryByRole('button', { name: 'Columns' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sort / })).not.toBeInTheDocument()
    const breakdownCall = history.mock.calls
      .map((call) => call[0] as { includeBreakdown?: boolean; kpiId?: string; nodes?: string })
      .find((query) => query.includeBreakdown === true)
    expect(breakdownCall?.kpiId).toBeUndefined()
    expect(breakdownCall?.nodes).toBe('practice:north')
  })

  it('asks for the months back to earliestMonth instead of 240', async () => {
    renderPage()
    expect(await screen.findByRole('button', { name: 'Scope' })).toBeInTheDocument()
    await chooseSelect('History horizon', 'All available')
    const available = monthsCoveringEarliest('2026-01')
    await waitFor(() => {
      const months = history.mock.calls.map((call) => (call[0] as { months?: number }).months)
      expect(months).toContain(available)
    })
    const months = history.mock.calls.map((call) => (call[0] as { months?: number }).months)
    expect(months).not.toContain(240)
  })

  it('filters the KPI cards by indicator class and domain', async () => {
    history.mockImplementation(() =>
      Promise.resolve({
        months: ['2026-01'],
        scope: {
          kind: 'practice',
          nodeId: 'practice:north',
          slug: 'north',
          label: 'North',
          earliestMonth: '2026-01',
          values: {
            'vcp.hours-available': [{ value: 3 }],
            'vcp.revenue-cents': [{ value: 4 }],
          },
          yoy: {},
        },
      }),
    )
    renderPage()
    expect(await screen.findByText('Provider hours available')).toBeInTheDocument()
    expect(screen.getByText('Revenue')).toBeInTheDocument()
    await chooseSelect('Indicator class', 'Lagging')
    expect(screen.queryByText('Provider hours available')).not.toBeInTheDocument()
    expect(screen.getByText('Revenue')).toBeInTheDocument()
    await chooseSelect('Indicator class', 'All')
    await chooseSelect('Domain', 'revenue')
    expect(screen.queryByText('Provider hours available')).not.toBeInTheDocument()
    expect(screen.getByText('Revenue')).toBeInTheDocument()
    await chooseSelect('Domain', 'All')
    expect(screen.queryByRole('textbox', { name: 'KPI search' })).not.toBeInTheDocument()
    // Revenue is lagging and hours is leading, so lagging plus capacity matches neither.
    await chooseSelect('Indicator class', 'Lagging')
    await chooseSelect('Domain', 'capacity')
    expect(screen.queryByText('Revenue')).not.toBeInTheDocument()
    expect(screen.queryByText('Provider hours available')).not.toBeInTheDocument()
    expect(screen.getByText('No KPIs match these filters.')).toBeInTheDocument()
  })

  it('indents every level under the selected network down to the location', async () => {
    pageState.tree = {
      nodes: [
        node('root', 'Hold', 'root', null),
        node('network:east', 'East', 'network', 'root'),
        node('practice:north', 'North', 'practice', 'network:east'),
        node('loc:main', 'Main', 'location', 'practice:north'),
      ],
      defaultSelection: ['root'],
    }
    const row = (id: string, label: string, kind: 'organization' | 'location', value: number) => ({
      kind,
      nodeId: id,
      slug: null,
      label,
      earliestMonth: '2026-01',
      values: { 'vcp.hours-available': [{ value }] },
      yoy: {},
    })
    history.mockImplementation(() =>
      Promise.resolve({
        months: ['2026-01'],
        scope: row('root', 'Hold', 'organization', 4),
        breakdown: [
          row('network:east', 'East', 'organization', 4),
          row('practice:north', 'North', 'organization', 4),
          row('loc:main', 'Main', 'location', 4),
        ],
      }),
    )
    renderPage()
    expect(
      await screen.findByRole('table', { name: 'KPI history: Provider hours available' }),
    ).toBeInTheDocument()
    const table = screen.getByRole('table', { name: 'KPI history: Provider hours available' })
    const indent = (name: string) => within(table).getByText(name).parentElement
    expect(indent('Hold')).toHaveStyle({ paddingLeft: '0rem' })
    expect(indent('East')).toHaveStyle({ paddingLeft: '1.25rem' })
    expect(indent('North')).toHaveStyle({ paddingLeft: '2.5rem' })
    // A practice starts collapsed, so its location is out of sight until it is opened.
    expect(within(table).queryByText('Main')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Expand North' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Expand North' }))
    expect(indent('Main')).toHaveStyle({ paddingLeft: '3.75rem' })

    await userEvent.click(screen.getByRole('button', { name: 'Collapse East' }))
    expect(within(table).queryByText('North')).not.toBeInTheDocument()
    expect(within(table).queryByText('Main')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Expand East' }))
    expect(indent('North')).toBeInTheDocument()
    expect(indent('Main')).toBeInTheDocument()
  })

  it('keeps a lone selected practice open so its locations show', async () => {
    pageState.tree = {
      nodes: [
        node('practice:north', 'North', 'practice', null),
        node('loc:main', 'Main', 'location', 'practice:north'),
      ],
      defaultSelection: ['practice:north'],
    }
    renderPage()
    const table = await screen.findByRole('table', {
      name: 'KPI history: Provider hours available',
    })
    expect(within(table).getByText('Main')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Collapse North' })).toBeInTheDocument()
  })

  it('retries a failed history load', async () => {
    history.mockRejectedValueOnce(new Error('nope'))
    renderPage()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Scope' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(history.mock.calls.length).toBeGreaterThan(1)
  })

  it('pools two practices, drops a location covered by its practice, and resets on org switch', async () => {
    pageState.tree = {
      nodes: [
        node('root', 'Hold', 'root', null),
        node('practice:north', 'North', 'practice', 'root'),
        node('loc:main', 'Main', 'location', 'practice:north'),
        node('practice:south', 'South', 'practice', 'root'),
      ],
      defaultSelection: ['root'],
    }
    const { rerender, client } = renderPage()
    expect(await screen.findByRole('button', { name: 'Scope' })).toBeInTheDocument()
    await openScope()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Hold' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'North' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'South' }))
    await waitFor(() => {
      expect(history.mock.calls.at(-1)?.[0]).toMatchObject({
        nodes: 'practice:north,practice:south',
      })
    })
    await userEvent.click(screen.getByRole('checkbox', { name: 'Main' }))
    await waitFor(() => {
      expect(history.mock.calls.at(-1)?.[0]).toMatchObject({ nodes: 'practice:south' })
    })
    await chooseSelect('History horizon', 'All available')

    pageState.org = 'other'
    pageState.tree = {
      nodes: [node('practice:east', 'East', 'practice', null)],
      defaultSelection: ['practice:east'],
    }
    rerender(
      <QueryClientProvider client={client}>
        <KpiHistoryRoute />
      </QueryClientProvider>,
    )
    await waitFor(() => {
      const last = history.mock.calls.at(-1)?.[0] as { nodes?: string; months?: number }
      expect(last.nodes).toBe('practice:east')
      expect(last.months).toBe(13)
    })
    expect(
      history.mock.calls
        .filter((call) => call[1] === 'other')
        .every((call) => (call[0] as { nodes?: string }).nodes === 'practice:east'),
    ).toBe(true)
  })

  it('drops a selected scope that disappears and does not send that id', async () => {
    pageState.tree = {
      nodes: [
        node('practice:north', 'North', 'practice', null),
        node('practice:south', 'South', 'practice', null),
      ],
      defaultSelection: ['practice:north'],
    }
    const { client } = renderPage()
    await openScope()
    await userEvent.click(await screen.findByRole('checkbox', { name: 'North' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'South' }))
    await waitFor(() => {
      expect(history.mock.calls.at(-1)?.[0]).toMatchObject({ nodes: 'practice:south' })
    })
    pageState.tree = {
      nodes: [node('practice:north', 'North', 'practice', null)],
      defaultSelection: ['practice:north'],
    }
    await client.invalidateQueries({ queryKey: ['kpi-history-tree', 'north'] })
    await waitFor(() => {
      expect(history.mock.calls.at(-1)?.[0]).toMatchObject({ nodes: 'practice:north' })
    })
    expect(screen.getByRole('button', { name: 'Scope' })).toBeInTheDocument()
  })
})
