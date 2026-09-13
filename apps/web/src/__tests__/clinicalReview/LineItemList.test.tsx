import { LineItemList } from '@/components/clinicalReview/LineItemList'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useCdrInvoices', () => ({
  useCdrLineItems: () => ({
    data: { items: [], page: 1, pageSize: 25, total: 0 },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

describe('LineItemList', () => {
  it('shows URL filter chrome and a clear-filters link', () => {
    render(
      <MemoryRouter initialEntries={['/clinical-review/line-items?invoice=inv1']}>
        <LineItemList />
      </MemoryRouter>,
    )
    expect(screen.getByText(/Filtered/)).toBeInTheDocument()
    expect(screen.getByText(/invoice inv1/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute(
      'href',
      '/clinical-review/line-items',
    )
  })
})
