import { describe, expect, it } from 'vitest'
import { serializePaymentItem } from '../cdrPaymentSerialize'

describe('serializePaymentItem', () => {
  it('maps payment fields to DTO', () => {
    const paidAt = new Date('2024-09-17T00:00:00.000Z')
    const dto = serializePaymentItem({
      payment: {
        slug: 'pay1',
        ehrId: 'ch_test',
        paidAt,
        amountCents: '-4900',
        transactionType: 'refund',
        paymentMethod: 'Credit/Debit Card',
        payerType: 'Patient',
        insurer: null,
        managedCarePlan: null,
        chargeId: 'ch_test',
        clinicName: 'Springfield',
        staffName: 'Beth Gidman',
        saleTaxableTotalCents: '0',
        saleNonTaxableTotalCents: '4900',
        saleTotalTaxCents: '0',
        saleTotalCents: '4900',
        saleReturnsTotalCents: '0',
        saleUnpaidTotalTaxRemainingCents: '0',
        refundReason: 'Patient returned device',
        refundedTo: 'Visa ending 4242',
        region: 'Midwest',
        paymentReference: 'ref-1',
        description: 'Refund for OtoSet',
      } as never,
      invoice: {
        slug: 'inv1',
        ehrId: '708827',
        issuedAt: paidAt,
        status: 'completed',
      } as never,
      lineItem: {
        slug: 'line1',
        description: 'OtoSet Special Event',
        typeCode: 'SVC',
        subtypeCode: 'OTHR',
      } as never,
      location: { slug: 'loc1', name: 'Springfield' } as never,
      staff: { slug: 'staff1', fullName: 'Beth Gidman' } as never,
      paymentCapture: null,
      canPhi: false,
    })

    expect(dto.slug).toBe('pay1')
    expect(dto.amountCents).toBe('-4900')
    expect(dto.transactionType).toBe('refund')
    expect(dto.invoice?.ehrId).toBe('708827')
    expect(dto.lineItem?.typeCode).toBe('SVC')
    expect(dto.lineItem?.description).toBeNull()
    expect(dto.location?.name).toBe('Springfield')
    expect(dto.ehrId).toBe('ch_test')
    expect(dto.refundReason).toBeNull()
    expect(dto.description).toBeNull()
    expect(dto.refundedTo).toBe('Visa ending 4242')
    expect(dto.region).toBe('Midwest')
    expect(dto.paymentReference).toBe('ref-1')
  })
})
