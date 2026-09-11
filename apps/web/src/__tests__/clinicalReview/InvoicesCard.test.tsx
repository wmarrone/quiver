import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { InvoicesCard } from '@/components/clinicalReview/PatientDetail/InvoicesCard'
import type { CdrInvoiceListItem, CdrLineItemListItem } from '@quiver/types'

const invoice: CdrInvoiceListItem = {
  slug: 'inv1',
  ehrId: '9001',
  issuedAt: '2026-05-11T00:00:00.000Z',
  status: 'completed',
  totalAmountCents: '11500',
  currency: 'USD',
  lineItemCount: 1,
  clinicName: 'Springfield',
  staffName: 'Beth Gidman',
  location: { slug: 'loc1', name: 'Springfield' },
  staff: { slug: 'staff1', fullName: 'Beth Gidman' },
  paymentSource: 'Private Pay',
  paymentSourceName: 'Private Pay',
  managedCarePlan: null,
  insurancePolicy: null,
  patient: {
    slug: 'pat1',
    displayFullName: 'Jane Doe',
    givenName: 'Jane',
    familyName: 'Doe',
    ehrId: '501',
  },
}

const line: CdrLineItemListItem = {
  slug: 'line1',
  ehrId: '555',
  description: 'Service A',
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
}

const lineItemsMock = vi.fn()

vi.mock('@/hooks/useCdrInvoices', () => ({
  useCdrInvoices: () => ({
    data: { items: [invoice], page: 1, pageSize: 25, total: 1 },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCdrLineItems: (query: { invoiceSlug?: string }, enabled = true) => {
    lineItemsMock(query, enabled)
    return {
      data:
        enabled && query.invoiceSlug === 'inv1'
          ? { items: [line], page: 1, pageSize: 100, total: 1 }
          : { items: [], page: 1, pageSize: 100, total: 0 },
      isLoading: false,
      isFetching: false,
      isError: false,
      refetch: vi.fn(),
    }
  },
}))

describe('InvoicesCard', () => {
  it('renders invoice billing context and loads lines for that invoice slug only', async () => {
    const user = userEvent.setup()
    render(
      <MemoryRouter>
        <InvoicesCard patientSlug="pat1" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('table', { name: 'Invoices' })).toBeInTheDocument()
    expect(screen.getByText('$115.00')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('Springfield')).toBeInTheDocument()
    expect(screen.getByText('Private Pay')).toBeInTheDocument()
    expect(screen.getByText('View all invoices')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Expand line items' }))
    expect(screen.getByText('Service A')).toBeInTheDocument()
    expect(screen.getByText('92557')).toBeInTheDocument()
    expect(lineItemsMock).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceSlug: 'inv1' }),
      true,
    )
  })
})
