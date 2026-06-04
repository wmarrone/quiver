import { describe, expect, it } from 'vitest'
import { hashSunoInvoiceCsvV1Payload } from '../sunoInvoiceCsvHashRecipe'
import type { SunoCsvInvoicePayload } from '../sunoLineItemsCsvParser'

function sampleInvoice(overrides?: Partial<SunoCsvInvoicePayload>): SunoCsvInvoicePayload {
  return {
    id: '1001',
    service_date: '2026-05-11',
    status: 'Completed',
    clinic: 'Springfield',
    patient: { id: '42' },
    staff: 'Provider',
    payment_source: 'Private Pay',
    payment_source_name: 'Private Pay',
    managed_care_plan: null,
    insurance_policy: null,
    lines: [
      {
        cpt_code: null,
        item: 'Fee item',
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
        tax_rate: '0%',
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
        delivered_at: '2026-05-11',
        external_account: null,
        referral_source: null,
        sub_referral_source: null,
        tags: null,
        occurrence: 1,
        occurrence_key: 'abc:1',
      },
    ],
    ...overrides,
  }
}

describe('hashSunoInvoiceCsvV1Payload', () => {
  it('is stable for identical payloads', () => {
    const a = hashSunoInvoiceCsvV1Payload(sampleInvoice())
    const b = hashSunoInvoiceCsvV1Payload(sampleInvoice())
    expect(a.hex).toBe(b.hex)
  })

  it('changes when status changes', () => {
    const a = hashSunoInvoiceCsvV1Payload(sampleInvoice())
    const b = hashSunoInvoiceCsvV1Payload(sampleInvoice({ status: 'Draft' }))
    expect(a.hex).not.toBe(b.hex)
  })
})
