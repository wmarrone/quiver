import { describe, expect, it } from 'vitest'
import {
  buildSunoPaymentCsvSlimCapture,
  hashSunoPaymentCsvV1Payload,
} from '../sunoPaymentCsvHashRecipe'
import type { SunoCsvPaymentPayload } from '../sunoPaymentsCsvParser'

const payload: SunoCsvPaymentPayload = {
  invoice_number: '708827',
  date: '2024-09-17',
  clinic: 'Springfield',
  staff: 'Beth Gidman',
  supervising_provider: null,
  patient: { id: '440212' },
  payer_type: 'Patient',
  insurer: null,
  managed_care_plan: null,
  payment_method: 'Credit/Debit Card',
  charge_id: 'ch_test',
  tilled_payment_status: null,
  tilled_payout_id: null,
  payment_reference: null,
  product_type: 'Service',
  product_subtype: 'Other',
  description: null,
  transaction_type: 'Payment',
  amount_cents: 4900,
  sale_taxable_total_cents: 0,
  sale_non_taxable_total_cents: 4900,
  sale_total_tax_cents: 0,
  sale_total_cents: 4900,
  sale_returns_total_cents: 0,
  sale_unpaid_total_tax_remaining_cents: 0,
  qbo_id: '231',
  sync_status: 'Completed',
  occurrence: 1,
  occurrence_key: 'abc:1',
}

describe('hashSunoPaymentCsvV1Payload', () => {
  it('is stable for identical payloads', () => {
    const a = hashSunoPaymentCsvV1Payload(payload)
    const b = hashSunoPaymentCsvV1Payload(payload)
    expect(a.hex).toBe(b.hex)
    expect(a.hashVersion).toBe(1)
  })

  it('changes when amount changes', () => {
    const a = hashSunoPaymentCsvV1Payload(payload)
    const b = hashSunoPaymentCsvV1Payload({ ...payload, amount_cents: 5000 })
    expect(a.hex).not.toBe(b.hex)
  })

  it('slim capture omits patient names (payload has no PHI fields)', () => {
    const slim = buildSunoPaymentCsvSlimCapture(payload)
    expect(slim.patient).toEqual({ id: '440212' })
    expect(slim.qbo_id).toBe('231')
  })
})
