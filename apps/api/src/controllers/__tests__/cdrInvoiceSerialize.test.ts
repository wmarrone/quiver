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
      ehrId: 'si-9',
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
      patientResponsibilityCents: '4000',
      insurerResponsibilityCents: '6000',
      billable: true,
      returnedAt: new Date('2026-04-01T00:00:00.000Z'),
      exchangedAt: null,
      deliveredAt: new Date('2026-03-20T00:00:00.000Z'),
      serialNumber: 'SN-TEST-001',
      tier: '1',
      referralSource: 'Internet',
      subReferralSource: 'Campaign A',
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
    expect(result.lineItems[0]?.ehrId).toBe('si-9')
    expect(result.lineItems[0]?.description).toBeNull()
    const serialized = serializeInvoiceLineItem(line, false)
    expect(serialized.ehrId).toBe('si-9')
    expect(serialized.description).toBeNull()
    expect(serialized.cptCode).toBe('92557')
    expect(serialized.lineAmountPaidCents).toBe('10000')
    expect(serialized.patientResponsibilityCents).toBe('4000')
    expect(serialized.insurerResponsibilityCents).toBe('6000')
    expect(serialized.billable).toBe(true)
    expect(serialized.returnedAt).toBe('2026-04-01')
    expect(serialized.exchangedAt).toBeNull()
    expect(serialized.deliveredAt).toBe('2026-03-20')
    expect(serialized.serialNumber).toBe('SN-TEST-001')
    expect(serialized.tier).toBe('1')
    expect(serialized.referralSource).toBe('Internet')
    expect(serialized.subReferralSource).toBe('Campaign A')
  })

  it('keeps null payer-split fields as null, not zero or false', () => {
    const line = {
      slug: 'line2',
      ehrId: 'si-10',
      description: 'Unsplit',
      cptCode: null,
      quantity: '1',
      unitAmountCents: '1000',
      totalAmountCents: '1000',
      lineTaxCents: null,
      costCents: null,
      lineAmountPaidCents: null,
      lineAmountAdjustedCents: null,
      lineAmountReturnedCents: null,
      patientResponsibilityCents: null,
      insurerResponsibilityCents: null,
      billable: null,
      typeCode: null,
      subtypeCode: null,
      returnedAt: null,
      exchangedAt: null,
      deliveredAt: null,
      serialNumber: null,
      tier: null,
      referralSource: null,
      subReferralSource: null,
    } as CdrLineItem
    const serialized = serializeInvoiceLineItem(line, true)
    expect(serialized.patientResponsibilityCents).toBeNull()
    expect(serialized.insurerResponsibilityCents).toBeNull()
    expect(serialized.billable).toBeNull()
  })
})
