import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DEFINITIONS, KPI_HISTORY_GROUPS } from '@quiver/definitions'
import { describe, expect, it, vi } from 'vitest'
import { KpiHistoryTable } from '@/routes/kpi-history/KpiHistoryTable'

const practice = { kind: 'practice' as const, slug: 'north', label: 'North', inactive: false }

describe('KPI history scope options', () => {
  it('lists an operating unit only when the scope list includes one', async () => {
    const onScope = vi.fn()
    const { rerender } = render(
      <KpiHistoryTable
        scopes={[practice]}
        months={['2026-01']}
        rows={[]}
        selectedScope="practice:north"
        onScope={onScope}
      />,
    )
    expect(screen.queryByRole('option', { name: 'Downtown' })).not.toBeInTheDocument()

    rerender(
      <KpiHistoryTable
        scopes={[
          practice,
          { kind: 'operatingUnit', slug: 'downtown', label: 'Downtown', inactive: false },
        ]}
        months={['2026-01']}
        rows={[]}
        selectedScope="practice:north"
        onScope={onScope}
      />,
    )
    expect(screen.getByRole('option', { name: 'Downtown' })).toBeInTheDocument()
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'KPI history scope' }),
      'operatingUnit:downtown',
    )
    expect(onScope).toHaveBeenCalledWith('operatingUnit:downtown')
  })

  it('explains a mixed-version blank and marks a pending KPI', () => {
    render(
      <KpiHistoryTable
        scopes={[practice]}
        months={['2026-01']}
        rows={[
          {
            id: 'vcp.revenue-cents',
            label: 'Revenue',
            cells: [{ value: null, nullReason: 'mixed_versions_pending_recompute' }],
          },
        ]}
        selectedScope="practice:north"
        onScope={vi.fn()}
      />,
    )
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText(/different calculation versions/)).toBeInTheDocument()
    expect(screen.getByText('Not yet reflected in reported numbers.')).toBeInTheDocument()
    expect(screen.getByText('Provisional')).toBeInTheDocument()
    expect(screen.getByText('Revenue')).toHaveAttribute(
      'title',
      expect.stringContaining('Sum of delivered revenue'),
    )
  })

  it('shows the server year-over-year value and the three blank sentences', () => {
    render(
      <KpiHistoryTable
        scopes={[practice]}
        months={Array.from(
          { length: 13 },
          (_, index) => `2025-${String(index + 1).padStart(2, '0')}`,
        )}
        rows={[
          {
            id: 'vcp.hours-available',
            label: 'Hours',
            cells: Array.from({ length: 13 }, () => ({
              value: null,
              nullReason: 'no_data' as const,
            })),
          },
        ]}
        selectedScope="practice:north"
        onScope={vi.fn()}
        yoy={{ 'vcp.hours-available': { kind: 'relativeChange', value: 0.1 } }}
        view="byKpi"
        kpiId="vcp.revenue-cents"
        byKpiRows={[
          {
            id: 'practice:north',
            label: 'North',
            cells: Array.from({ length: 13 }, () => ({
              value: null,
              nullReason: 'no_data' as const,
            })),
            yoy: { kind: 'relativeChange', value: 0.1 },
          },
        ]}
      />,
    )
    expect(screen.getByRole('table', { name: 'KPI history by KPI' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'North' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'Downtown' })).not.toBeInTheDocument()
    expect(screen.getByText('10.0%')).toHaveClass('text-green-700')
    expect(screen.getAllByText(/there is no activity to report/).length).toBeGreaterThan(0)
    expect(screen.getByText('Not yet reflected in reported numbers.')).toBeInTheDocument()
  })

  it('colors a lower-is-better drop as an improvement and stamps the open month', () => {
    render(
      <KpiHistoryTable
        scopes={[practice]}
        months={[
          ...Array.from({ length: 12 }, (_, index) => `2025-${String(index + 1).padStart(2, '0')}`),
          '2026-11',
        ]}
        rows={[
          {
            id: 'vcp.decline-rate',
            label: 'Decline',
            cells: Array.from({ length: 13 }, () => ({ value: 1 })),
          },
        ]}
        selectedScope="practice:north"
        onScope={vi.fn()}
        yoy={{ 'vcp.decline-rate': { kind: 'relativeChange', value: -0.1 } }}
        openMonth="2026-11"
        currentMonthComputedAt="2026-11-08T15:04:00.000Z"
      />,
    )
    expect(screen.getByText('-10.0%')).toHaveClass('text-green-700')
    expect(screen.getByText(/as of 2026-11-08 15:04/)).toBeInTheDocument()
  })

  it('shows class, direction, and pooling on the grouping reference', () => {
    render(
      <KpiHistoryTable
        scopes={[practice]}
        months={['2026-01']}
        rows={[{ id: 'vcp.revenue-cents', label: 'Revenue', cells: [{ value: 1 }] }]}
        selectedScope="practice:north"
        onScope={vi.fn()}
        view="grouping"
      />,
    )
    expect(screen.getByRole('button', { name: 'Sort Class ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Direction ascending' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sort Pooling ascending' })).toBeInTheDocument()
    expect(screen.getAllByText('Leading').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Lower is better').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Provisional').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Not yet reflected in reported numbers.').length).toBeGreaterThan(0)
  })

  it('formats every catalog unit and both active-database notes', () => {
    const seen = new Map<string, string>()
    for (const group of KPI_HISTORY_GROUPS) {
      const unit = DEFINITIONS.find((entry) => entry.id === group.id)?.unit ?? 'none'
      if (!seen.has(unit)) seen.set(unit, group.id)
    }
    const sample: Record<string, { value: number; text: string }> = {
      cents: { value: 2501, text: '$25.01' },
      dollars: { value: 26, text: '$26.00' },
      percent: { value: 50, text: '50.0%' },
      hours: { value: 2, text: '2.0 h' },
      minutes: { value: 90, text: '90 min' },
      days: { value: 1.5, text: '1.5 d' },
      count: { value: 1200, text: '1,200' },
      none: { value: 1.5, text: '1.5' },
    }
    const rows = [...seen.entries()].map(([unit, id]) => {
      const chosen = sample[unit]
      expect(chosen, unit).toBeDefined()
      return { id, label: unit, cells: [{ value: chosen.value }] }
    })
    if (!rows.some((row) => row.id === 'vcp.active-database')) {
      rows.push({ id: 'vcp.active-database', label: 'Active database', cells: [{ value: 2 }] })
    }
    const { rerender } = render(
      <KpiHistoryTable
        scopes={[practice]}
        months={['2026-10']}
        rows={rows}
        selectedScope="practice:north"
        onScope={vi.fn()}
        notes={{ 'vcp.active-database': 'sum_of_locations' }}
      />,
    )
    for (const [unit] of seen) {
      expect(screen.getByText(sample[unit].text)).toBeInTheDocument()
    }
    expect(
      screen.getByText('Sum of locations; a patient seen at two locations counts at each.'),
    ).toBeInTheDocument()
    rerender(
      <KpiHistoryTable
        scopes={[practice]}
        months={['2026-10']}
        rows={rows}
        selectedScope="practice:north"
        onScope={vi.fn()}
        notes={{ 'vcp.active-database': 'sum_of_practices' }}
      />,
    )
    expect(
      screen.getByText(
        "Sum of each practice's count; patient identity is not linked across practices.",
      ),
    ).toBeInTheDocument()
  })
})
