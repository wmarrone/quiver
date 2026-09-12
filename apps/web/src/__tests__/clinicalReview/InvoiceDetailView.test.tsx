import { InvoiceDetailView } from '@/components/clinicalReview/InvoiceDetailView'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { CdrInvoiceDetailResponse } from '@quiver/types'

const invoice: CdrInvoiceDetailResponse = {
  slug: 'inv1',
  ehrId: '9001',
  issuedAt: '2026-05-11T00:00:00.000Z',
  status: 'completed',
  totalAmountCents: '8500',
  currency: 'USD',
  clinicName: 'Springfield',
  staffName: 'Beth Gidman',
  location: { slug: 'loc1', name: 'Springfield' },
  staff: { slug: 'staff1', fullName: 'Beth Gidman' },
  paymentSource: 'Private Pay',
  paymentSourceName: 'Private Pay',
  managedCarePlan: null,
  insurancePolicy: null,
  latestCapture: null,
  settlementCents: '8500',
  rawPayloadAccess: 'granted',
  patient: {
    slug: 'pat1',
    displayFullName: 'Jane Doe',
    givenName: 'Jane',
    familyName: 'Doe',
    ehrId: '501',
  },
  adjustments: [],
  lineItems: [
    {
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
      lineAmountAdjustedCents: null,
      lineAmountReturnedCents: null,
      patientResponsibilityCents: null,
      insurerResponsibilityCents: null,
      billable: null,
      typeCode: null,
      subtypeCode: null,
      returnedAt: null,
      exchangedAt: null,
      deliveredAt: '2026-05-11',
      serialNumber: null,
      tier: null,
      referralSource: null,
      subReferralSource: null,
    },
  ],
}

vi.mock('@/hooks/useCdrInvoices', () => ({
  useCdrInvoice: () => ({
    data: invoice,
    isLoading: false,
    isError: false,
  }),
}))

describe('InvoiceDetailView payer split', () => {
  it('renders null patient/insurer responsibility and billable as em dash, not $0.00', () => {
    render(
      <MemoryRouter>
        <InvoiceDetailView invoiceSlug="inv1" />
      </MemoryRouter>,
    )
    const rows = screen.getAllByRole('row')
    const dataRow = rows[1]
    expect(dataRow).toBeDefined()
    const cells = within(dataRow!).getAllByRole('cell')
    expect(cells[15]?.textContent).toBe('—')
    expect(cells[16]?.textContent).toBe('—')
    expect(cells[17]?.textContent).toBe('—')
    expect(cells[15]?.textContent).not.toBe('$0.00')
    expect(cells[18]?.textContent).toBe('$85.00')
  })
})
