import { PaymentsCard } from '@/components/clinicalReview/PatientDetail/PaymentsCard'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'

const basePatient = {
  slug: 'pat1',
  givenName: 'Jane',
  familyName: 'Doe',
  displayFullName: 'Jane Doe',
  dateOfBirth: null,
  ehrId: '440212',
  ehrUpdatedAt: null,
  deactivatedAt: null,
  middleName: null,
  preferredName: null,
  sex: null,
  gender: null,
  email: null,
  phone: null,
  addressLine1: null,
  addressLine2: null,
  city: null,
  state: null,
  postalCode: null,
  country: null,
  preferredClinicEhrId: null,
  preferredProviderEhrId: null,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
}

describe('PaymentsCard', () => {
  it('shows payment rows and view-all link', () => {
    render(
      <MemoryRouter>
        <PaymentsCard
          data={{
            patient: basePatient,
            policies: [],
            preferredClinic: null,
            preferredProvider: null,
            visits: [],
            measures: [],
            devices: [],
            invoices: [],
            payments: [
              {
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
                invoice: { slug: 'inv1', ehrId: '708827', issuedAt: null, status: null },
                lineItem: null,
                latestCapture: null,
              },
            ],
            latestCapture: null,
            rawPayloadAccess: 'denied',
          }}
          paymentsListPath="/clinical-review/payments"
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Payments')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'View all payments' })).toHaveAttribute(
      'href',
      '/clinical-review/payments?patient=pat1',
    )
    expect(screen.getByRole('link', { name: '708827' })).toBeInTheDocument()
  })
})
