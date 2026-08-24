import { describe, expect, it } from 'vitest'
import {
  projectCdrInvoiceFromSunoCsv,
  projectCdrLineItemFromSunoCsv,
  sumInvoiceLineTotalsCents,
  sunoCsvInvoiceStatusToKey,
} from '../sunoInvoiceProjections'
import type { SunoCsvInvoicePayload } from '../sunoLineItemsCsvParser'

describe('sunoInvoiceProjections', () => {
  const payload: SunoCsvInvoicePayload = {
    id: '1001',
    service_date: '2026-05-11',
    status: 'Completed',
    clinic: 'Springfield',
    patient: { id: '42' },
    staff: null,
    payment_source: null,
    payment_source_name: null,
    managed_care_plan: null,
    insurance_policy: null,
    lines: [
      {
        cpt_code: null,
        item: 'A',
        type: 'Fee',
        subtype: null,
        tier: null,
        unit_price_cents: 8500,
        unit_discount_cents: 0,
        quantity: '1',
        line_total_before_discount_cents: 8500,
        discount_amount_cents: 0,
        line_total_before_tax_cents: 8500,
        taxable: false,
        tax_rate: null,
        taxable_amount_cents: 0,
        line_tax_cents: 0,
        line_total_cents: 8500,
        repair_warranty: null,
        loss_damage_warranty: null,
        cost_cents: 0,
        serial_number: null,
        line_amount_paid_cents: 0,
        line_amount_adjusted_cents: 0,
        line_returned_amount_cents: 0,
        returned_at: null,
        exchanged_at: null,
        delivered_at: null,
        external_account: null,
        referral_source: null,
        sub_referral_source: null,
        tags: null,
        occurrence: 1,
        occurrence_key: 'abc:1',
      },
      {
        cpt_code: null,
        item: 'B',
        type: 'Accessory',
        subtype: null,
        tier: null,
        unit_price_cents: 1500,
        unit_discount_cents: 0,
        quantity: '2',
        line_total_before_discount_cents: 3000,
        discount_amount_cents: 0,
        line_total_before_tax_cents: 3000,
        taxable: false,
        tax_rate: null,
        taxable_amount_cents: 0,
        line_tax_cents: 0,
        line_total_cents: 3000,
        repair_warranty: null,
        loss_damage_warranty: null,
        cost_cents: 0,
        serial_number: null,
        line_amount_paid_cents: 0,
        line_amount_adjusted_cents: 0,
        line_returned_amount_cents: 0,
        returned_at: null,
        exchanged_at: null,
        delivered_at: null,
        external_account: null,
        referral_source: null,
        sub_referral_source: null,
        tags: null,
        occurrence: 1,
        occurrence_key: 'def:1',
      },
    ],
  }

  it('maps status keys', () => {
    expect(sunoCsvInvoiceStatusToKey('Ready To Bill')).toBe('ready_to_bill')
  })

  it('sums line totals for invoice total', () => {
    expect(sumInvoiceLineTotalsCents(payload)).toBe(11_500)
    const projected = projectCdrInvoiceFromSunoCsv(payload)
    expect(projected.totalAmountCents).toBe('11500')
    expect(projected.status).toBe('completed')
    expect(projected.currency).toBe('USD')
    expect(projected.clinicName).toBe('Springfield')
    expect(projected.paymentSource).toBeNull()
    expect(projected.issuedAt?.toISOString()).toBe('2026-05-11T00:00:00.000Z')
  })

  it('projects line tax, cost, and paid amounts', () => {
    const line = payload.lines[0]!
    line.cpt_code = '92557'
    line.line_tax_cents = 100
    line.cost_cents = 5000
    line.line_amount_paid_cents = 8500
    const projected = projectCdrLineItemFromSunoCsv('1001', line)
    expect(projected.cptCode).toBe('92557')
    expect(projected.lineTaxCents).toBe('100')
    expect(projected.costCents).toBe('5000')
    expect(projected.lineAmountPaidCents).toBe('8500')
    expect(projected.typeCode).toBe('FEE')
    expect(projected.subtypeCode).toBeNull()
  })

  it('maps CSV type labels to product type codes', () => {
    const projected = projectCdrLineItemFromSunoCsv('1001', {
      ...payload.lines[1]!,
      type: 'Hearing Aid',
      subtype: 'Other',
    })
    expect(projected.typeCode).toBe('HAID')
    expect(projected.subtypeCode).toBe('OTHR')
  })

  it('projects sale-context dates, serial, tier, and referral fields', () => {
    const projected = projectCdrLineItemFromSunoCsv('1001', {
      ...payload.lines[0]!,
      returned_at: '2026-04-01',
      exchanged_at: '2026-04-15',
      delivered_at: '2026-03-20',
      serial_number: 'SN-TEST-001',
      tier: '1',
      referral_source: 'Internet',
      sub_referral_source: 'Campaign A',
    })
    expect(projected.returnedAt?.toISOString()).toBe('2026-04-01T00:00:00.000Z')
    expect(projected.exchangedAt?.toISOString()).toBe('2026-04-15T00:00:00.000Z')
    expect(projected.deliveredAt?.toISOString()).toBe('2026-03-20T00:00:00.000Z')
    expect(projected.serialNumber).toBe('SN-TEST-001')
    expect(projected.tier).toBe('1')
    expect(projected.referralSource).toBe('Internet')
    expect(projected.subReferralSource).toBe('Campaign A')
  })

  it('leaves sale-context fields null when absent', () => {
    const projected = projectCdrLineItemFromSunoCsv('1001', payload.lines[0]!)
    expect(projected.returnedAt).toBeNull()
    expect(projected.exchangedAt).toBeNull()
    expect(projected.deliveredAt).toBeNull()
    expect(projected.serialNumber).toBeNull()
    expect(projected.tier).toBeNull()
    expect(projected.referralSource).toBeNull()
    expect(projected.subReferralSource).toBeNull()
  })
})
