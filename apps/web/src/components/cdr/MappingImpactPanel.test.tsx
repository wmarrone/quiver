import { MappingImpactPanel } from '@/components/cdr/MappingImpactPanel'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getMappingImpact = vi.fn()

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({
    cdr: {
      getMappingImpact,
    },
  }),
}))

function renderPanel(compact = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <MemoryRouter>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    )
  }
  return render(<MappingImpactPanel kind="fee" compact={compact} />, {
    wrapper: Wrapper,
  })
}

describe('MappingImpactPanel', () => {
  beforeEach(() => {
    getMappingImpact.mockReset()
  })

  it('renders affected KPIs and datapoints in full mode', async () => {
    getMappingImpact.mockResolvedValue({
      kind: 'fee',
      ruleIds: ['rule.fee-mapping'],
      datapoints: [{ id: 'dp.net_sales', label: 'Net Sales' }],
      kpis: [
        { id: 'kpi.asp', label: 'Average Selling Price' },
        { id: 'kpi.revenue', label: 'Total Revenue' },
      ],
    })

    renderPanel(false)

    expect(await screen.findByText('Changes here affect 2 KPI(s)')).toBeInTheDocument()
    expect(screen.getByText('Average Selling Price')).toBeInTheDocument()
    expect(screen.getByText('Total Revenue')).toBeInTheDocument()
    expect(screen.getByText(/Datapoints: Net Sales/)).toBeInTheDocument()
  })

  it('omits datapoints line in compact mode', async () => {
    getMappingImpact.mockResolvedValue({
      kind: 'fee',
      ruleIds: ['rule.fee-mapping'],
      datapoints: [{ id: 'dp.net_sales', label: 'Net Sales' }],
      kpis: [{ id: 'kpi.asp', label: 'Average Selling Price' }],
    })

    renderPanel(true)

    expect(await screen.findByText('Changes here affect 1 KPI(s)')).toBeInTheDocument()
    expect(screen.queryByText(/Datapoints:/)).not.toBeInTheDocument()
  })

  it('renders nothing on error', async () => {
    getMappingImpact.mockRejectedValue(new Error('fail'))
    const { container } = renderPanel()
    await vi.waitFor(() => {
      expect(container.firstChild).toBeNull()
    })
  })
})
