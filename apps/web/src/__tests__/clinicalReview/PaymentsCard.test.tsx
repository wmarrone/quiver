import { PaymentsCard } from '@/components/clinicalReview/PatientDetail/PaymentsCard'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { CdrPaymentListItem } from '@quiver/types'

const payment: CdrPaymentListItem = {
  slug: 'pay1',
  ehrId: 'ch_test',
  paidAt: '2024-09-17T00:00:00.000Z',
  amountCents: '4900',
  transactionType: 'payment',
  paymentMethod: 'Cash',
  payerType: 'Patient',
  insurer: null,
  managedCarePlan: null,
  chargeId: null,
  clinicName: 'Springfield',
  staffName: 'Staff A',
  location: null,
  staff: null,
  saleTaxableTotalCents: null,
  saleNonTaxableTotalCents: null,
  saleTotalTaxCents: null,
  saleTotalCents: null,
  saleReturnsTotalCents: null,
  saleUnpaidTotalTaxRemainingCents: null,
  refundReason: null,
  refundedTo: null,
  region: null,
  paymentReference: null,
  description: null,
  invoice: { slug: 'inv1', ehrId: '708827', issuedAt: null, status: null },
  lineItem: null,
  latestCapture: null,
  patient: {
    slug: 'pat1',
    displayFullName: 'Jane Doe',
    givenName: 'Jane',
    familyName: 'Doe',
    ehrId: '440212',
  },
}

vi.mock('@/hooks/useCdrPayments', () => ({
  useCdrPayments: () => ({
    data: { items: [payment], page: 1, pageSize: 25, total: 1 },
    isLoading: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(),
  }),
}))

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatient: () => ({
    data: { rawPayloadAccess: 'denied' },
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
}))

describe('PaymentsCard', () => {
  it('shows payment rows and view-all link', () => {
    render(
      <MemoryRouter>
        <PaymentsCard patientSlug="pat1" paymentsListPath="/clinical-review/payments" />
      </MemoryRouter>,
    )

    expect(screen.getByRole('table', { name: 'Payments' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View all payments' })).toHaveAttribute(
      'href',
      '/clinical-review/payments?patient=pat1',
    )
    expect(screen.getByRole('link', { name: '708827' })).toBeInTheDocument()
  })
})
