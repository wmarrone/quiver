import { InvoiceLineItemsExpand } from '@/components/clinicalReview/PatientDetail/InvoiceLineItemsExpand'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { CdrLineItemListItem } from '@quiver/types'

const line = (slug: string, description: string): CdrLineItemListItem => ({
  slug,
  ehrId: '555',
  description,
  cptCode: '92557',
  quantity: '1',
  unitAmountCents: '8500',
  totalAmountCents: '8500',
  lineTaxCents: '0',
  costCents: '5000',
  lineAmountPaidCents: '8500',
  patientResponsibilityCents: null,
  insurerResponsibilityCents: null,
  billable: null,
  returnedAt: null,
  exchangedAt: null,
  deliveredAt: '2026-05-11',
  serialNumber: null,
  tier: null,
  referralSource: null,
  subReferralSource: null,
  invoice: {
    slug: 'inv1',
    ehrId: '9001',
    issuedAt: '2026-05-11T00:00:00.000Z',
    status: 'completed',
    clinicName: 'Springfield',
    staffName: 'Beth Gidman',
    location: { slug: 'loc1', name: 'Springfield' },
    staff: { slug: 'staff1', fullName: 'Beth Gidman' },
  },
  patient: { slug: 'pat1', displayFullName: 'Jane Doe', ehrId: '501' },
})

const lineItemsMock = vi.fn()

vi.mock('@/hooks/useCdrInvoices', () => ({
  useCdrLineItems: (
    query: { invoiceSlug?: string; page?: number; limit?: number },
    enabled = true,
  ) => {
    lineItemsMock(query, enabled)
    const page = query.page ?? 1
    const items = page === 1 ? [line('line1', 'Service A')] : [line('line2', 'Service B')]
    return {
      data:
        enabled && query.invoiceSlug === 'inv1'
          ? { items, page, pageSize: 100, total: 150 }
          : { items: [], page: 1, pageSize: 100, total: 0 },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    }
  },
}))

describe('InvoiceLineItemsExpand', () => {
  it('loads that invoice slug and pages when total exceeds 100', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <InvoiceLineItemsExpand invoiceSlug="inv1" />
      </MemoryRouter>,
    )
    expect(screen.getByText('Service A')).toBeInTheDocument()
    expect(lineItemsMock).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceSlug: 'inv1', page: 1, limit: 100 }),
      true,
    )
    expect(screen.getByText(/Showing 1 of 150 line items/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View all on Line items' })).toHaveAttribute(
      'href',
      '/clinical-review/line-items?invoice=inv1',
    )
    await user.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByText('Service B')).toBeInTheDocument()
    expect(lineItemsMock).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceSlug: 'inv1', page: 2, limit: 100 }),
      true,
    )
  })
})
