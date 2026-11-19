import { render, screen, within } from '@testing-library/react'
import { DEFINITIONS, KPI_HISTORY_GROUPS } from '@quiver/definitions'
import { describe, expect, it } from 'vitest'
import { formatKpiValue } from '@/routes/kpi-history/formatKpi'
import { KpiHistoryTable, type KpiHistorySection } from '@/routes/kpi-history/KpiHistoryTable'

function section(
  kpiId: string,
  cells: KpiHistorySection['rows'][number]['cells'],
  yoy?: KpiHistorySection['rows'][number]['yoy'],
): KpiHistorySection {
  return {
    kpiId,
    rows: [{ id: `practice:${kpiId}`, label: 'North', cells, yoy }],
  }
}

describe('KPI history table', () => {
  it('shows an empty state when no KPI matches', () => {
    render(<KpiHistoryTable months={['2026-01']} sections={[]} />)
    expect(screen.getByText('No KPI history for this scope.')).toBeInTheDocument()
  })

  it('explains a mixed-version blank and marks a pending KPI', () => {
    render(
      <KpiHistoryTable
        months={['2026-01']}
        sections={[
          section('vcp.revenue-cents', [
            { value: null, nullReason: 'mixed_versions_pending_recompute' },
          ]),
        ]}
      />,
    )
    expect(screen.getByRole('heading', { name: /^Revenue/ })).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.getByText(/different calculation versions/)).toBeInTheDocument()
    expect(screen.queryByText('Not yet reflected in reported numbers.')).not.toBeInTheDocument()
    expect(screen.getByText('Provisional')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /^Revenue/ })).toHaveAttribute(
      'title',
      expect.stringContaining('Sum of delivered revenue'),
    )
    expect(
      screen.getByRole('heading', { name: /^Revenue/ }).closest('[data-slot="card"]'),
    ).not.toBeNull()
    expect(screen.getByRole('heading', { name: /^Revenue/ })).toHaveClass('text-xl')
  })

  it('badges each card header with its domain and as a leading or lagging indicator', () => {
    const leadingGroup = KPI_HISTORY_GROUPS.find((group) => group.kpiClass === 'leading')!
    const laggingGroup = KPI_HISTORY_GROUPS.find((group) => group.kpiClass === 'lagging')!
    const leading = leadingGroup.id
    const lagging = laggingGroup.id
    render(
      <KpiHistoryTable
        months={['2026-01']}
        sections={[section(leading, [{ value: 1 }]), section(lagging, [{ value: 2 }])]}
      />,
    )
    const cards = [...document.querySelectorAll('[data-slot="card"]')]
    expect(cards).toHaveLength(2)
    const badges = (card: Element | undefined) =>
      [...(card?.querySelectorAll('[data-slot="card-header"] [data-slot="badge"]') ?? [])].map(
        (badge) => badge.textContent,
      )
    expect(badges(cards[0])).toEqual([leadingGroup.domain, 'Leading'])
    expect(badges(cards[1])).toEqual([laggingGroup.domain, 'Lagging'])
    expect(within(cards[0] as HTMLElement).getByTestId('kpi-domain-badge')).toHaveClass(
      'capitalize',
    )
  })

  it('shows the server year-over-year value and the three blank sentences', () => {
    render(
      <KpiHistoryTable
        months={Array.from(
          { length: 13 },
          (_, index) => `2025-${String(index + 1).padStart(2, '0')}`,
        )}
        sections={[
          section(
            'vcp.revenue-cents',
            Array.from({ length: 13 }, () => ({ value: null, nullReason: 'no_data' as const })),
            { kind: 'relativeChange', value: 0.1 },
          ),
        ]}
      />,
    )
    expect(screen.getByRole('table', { name: 'KPI history: Revenue' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'North' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'Downtown' })).not.toBeInTheDocument()
    expect(screen.getByText('10.0%')).toHaveClass('text-green-700')
    expect(screen.getAllByText(/there is no activity to report/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Not yet reflected in reported numbers.')).not.toBeInTheDocument()
  })

  it('colors a lower-is-better drop as an improvement and stamps the open month', () => {
    render(
      <KpiHistoryTable
        months={[
          ...Array.from({ length: 12 }, (_, index) => `2025-${String(index + 1).padStart(2, '0')}`),
          '2026-11',
        ]}
        sections={[
          section(
            'vcp.decline-rate',
            Array.from({ length: 13 }, () => ({ value: 1 })),
            { kind: 'relativeChange', value: -0.1 },
          ),
        ]}
        openMonth="2026-11"
        currentMonthComputedAt="2026-11-08T15:04:00.000Z"
      />,
    )
    expect(screen.getByText('-10.0%')).toHaveClass('text-green-700')
    expect(screen.getByText(/as of 2026-11-08 15:04/)).toBeInTheDocument()
  })

  it('leaves a neutral year-over-year change uncolored and unnamed', () => {
    render(
      <KpiHistoryTable
        months={Array.from(
          { length: 13 },
          (_, index) => `2025-${String(index + 1).padStart(2, '0')}`,
        )}
        sections={[
          section(
            'vcp.existing-seen-rate',
            Array.from({ length: 13 }, () => ({ value: 1 })),
            {
              kind: 'relativeChange',
              value: 0.1,
            },
          ),
        ]}
      />,
    )
    expect(screen.getByText('10.0%')).not.toHaveClass('text-green-700')
    expect(screen.getByText('10.0%')).not.toHaveClass('text-red-700')
    const heading = screen.getByRole('heading', { name: /Existing/ })
    expect(heading).not.toHaveTextContent(/lower is better/i)
    expect(heading).not.toHaveTextContent(/higher is better/i)
  })

  it('formats every catalog unit and both active-database notes', () => {
    const seen = new Map<string, string>()
    for (const group of KPI_HISTORY_GROUPS) {
      const unit = DEFINITIONS.find((entry) => entry.id === group.id)?.unit ?? 'none'
      if (!seen.has(unit)) seen.set(unit, group.id)
    }
    const sample: Record<string, number> = {
      cents: 2501,
      dollars: 26,
      percent: 50,
      hours: 2,
      minutes: 90,
      days: 1.5,
      count: 1200,
      none: 1.5,
    }
    const sections = [...seen.entries()].map(([unit, id]) => {
      const value = sample[unit]
      expect(value, unit).toBeDefined()
      return section(id, [{ value: value ?? 0 }])
    })
    const rendered = new Map(
      [...seen.entries()].map(([unit, id]) => [unit, formatKpiValue(id, sample[unit] ?? 0)]),
    )
    if (!sections.some((row) => row.kpiId === 'vcp.active-database')) {
      sections.push(section('vcp.active-database', [{ value: 2 }]))
    }
    const { rerender } = render(
      <KpiHistoryTable
        months={['2026-10']}
        sections={sections}
        notes={{ 'vcp.active-database': 'sum_of_locations' }}
      />,
    )
    expect(formatKpiValue('vcp.existing-seen-rate', 1.5)).toBe('1.50x')
    for (const [unit, text] of rendered) {
      expect(screen.getByText(text), unit).toBeInTheDocument()
    }
    expect(
      screen.getByText('Sum of locations; a patient seen at two locations counts at each.'),
    ).toBeInTheDocument()
    rerender(
      <KpiHistoryTable
        months={['2026-10']}
        sections={sections}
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
