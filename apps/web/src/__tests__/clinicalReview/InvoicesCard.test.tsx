import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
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
        issuedAt: '2026-05-11T00:00:00.000Z',
        status: 'completed',
        totalAmountCents: '11500',
        currency: 'USD',
        lineItems: [
          {
            slug: 'line1',
            description: 'Service A',
            quantity: '1',
            unitAmountCents: '8500',
            totalAmountCents: '8500',
          },
          {
            slug: 'line2',
            description: 'Accessory B',
            quantity: '1',
            unitAmountCents: '3000',
            totalAmountCents: '3000',
          },
        ],
        latestCapture: null,
      },
    ],
    latestCapture: null,
    rawPayloadAccess: 'denied',
  }
}

describe('InvoicesCard', () => {
  it('renders invoice total and line count', () => {
    render(<InvoicesCard data={sampleDetail()} />)
    expect(screen.getByText('Invoices')).toBeInTheDocument()
    expect(screen.getByText('$115.00')).toBeInTheDocument()
    expect(screen.getByText('2')).toBeInTheDocument()
    expect(screen.getByText('completed')).toBeInTheDocument()
  })
})
