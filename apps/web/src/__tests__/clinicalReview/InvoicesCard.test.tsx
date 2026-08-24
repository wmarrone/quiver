import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { InvoicesCard } from '@/components/clinicalReview/PatientDetail/InvoicesCard'
import type { CdrPatientDetailResponse } from '@quiver/types'

function sampleDetail(): CdrPatientDetailResponse {
  return {
    patient: {
      slug: 'pat1',
      givenName: 'Jane',
      familyName: 'Doe',
      displayFullName: 'Jane Doe',
      dateOfBirth: '1980-01-01',
      ehrId: '501',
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
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    policies: [],
    preferredClinic: null,
    preferredProvider: null,
    visits: [],
    measures: [],
    devices: [],
    invoices: [
      {
        slug: 'inv1',
        ehrId: '9001',
        issuedAt: '2026-05-11T00:00:00.000Z',
        status: 'completed',
        totalAmountCents: '11500',
        currency: 'USD',
        clinicName: 'Springfield',
        staffName: 'Beth Gidman',
        location: { slug: 'loc1', name: 'Springfield' },
        staff: { slug: 'staff1', fullName: 'Beth Gidman' },
        paymentSource: 'Private Pay',
        paymentSourceName: 'Private Pay',
        managedCarePlan: null,
        insurancePolicy: null,
        lineItems: [
          {
            slug: 'line1',
            description: 'Service A',
            typeCode: 'SVC',
            subtypeCode: 'OTHR',
            cptCode: '92557',
            quantity: '1',
            unitAmountCents: '8500',
            totalAmountCents: '8500',
            lineTaxCents: '0',
            costCents: '5000',
            lineAmountPaidCents: '8500',
            lineAmountAdjustedCents: '0',
            lineAmountReturnedCents: '0',
            returnedAt: null,
            exchangedAt: null,
            deliveredAt: '2026-05-11',
            serialNumber: null,
            tier: null,
            referralSource: null,
            subReferralSource: null,
          },
        ],
        latestCapture: null,
      },
    ],
    payments: [],
    latestCapture: null,
    rawPayloadAccess: 'denied',
  }
}

describe('InvoicesCard', () => {
  it('renders invoice billing context and line fields', () => {
    render(
      <MemoryRouter>
        <InvoicesCard data={sampleDetail()} />
      </MemoryRouter>,
    )
    expect(screen.getByText('Invoices')).toBeInTheDocument()
    expect(screen.getByText('$115.00')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('Springfield')).toBeInTheDocument()
    expect(screen.getByText('Private Pay')).toBeInTheDocument()
    expect(screen.getByText('View all invoices')).toBeInTheDocument()
  })
})
