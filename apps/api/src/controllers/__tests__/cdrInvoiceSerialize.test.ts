import { describe, expect, it } from 'vitest'
import { serializeInvoiceItem, serializeInvoiceLineItem } from '../cdrInvoiceSerialize'
import type { CdrInvoice } from '../../entities/CdrInvoice'
import type { CdrLineItem } from '../../entities/CdrLineItem'

describe('cdrInvoiceSerialize', () => {
  it('serializes invoice and line billing fields', () => {
    const invoice = {
      slug: 'inv1',
      ehrId: '9001',
      issuedAt: new Date('2026-05-11T00:00:00.000Z'),
      status: 'completed',
      totalAmountCents: '10000',
      currency: 'USD',
      clinicName: 'Springfield',
      staffName: 'Beth Gidman',
      paymentSource: 'Private Pay',
      paymentSourceName: 'Private Pay',
      managedCarePlan: null,
      insurancePolicy: null,
      sourceCaptureId: '1',
    } as CdrInvoice

    const line = {
      slug: 'line1',
      description: 'Service',
      cptCode: '92557',
      quantity: '1',
      unitAmountCents: '10000',
      totalAmountCents: '10000',
      lineTaxCents: '0',
      costCents: '5000',
      lineAmountPaidCents: '10000',
      lineAmountAdjustedCents: '0',
      lineAmountReturnedCents: '0',
    } as CdrLineItem

    const result = serializeInvoiceItem({
      invoice,
      lineItems: [line],
      location: { slug: 'loc1', name: 'Springfield' } as never,
      staff: { slug: 'staff1', fullName: 'Beth Gidman' } as never,
      invoiceCapture: null,
      canPhi: false,
    })

    expect(result.clinicName).toBe('Springfield')
    expect(result.location?.slug).toBe('loc1')
    expect(result.staff?.fullName).toBe('Beth Gidman')
    expect(serializeInvoiceLineItem(line).cptCode).toBe('92557')
    expect(serializeInvoiceLineItem(line).lineAmountPaidCents).toBe('10000')
  })
})
