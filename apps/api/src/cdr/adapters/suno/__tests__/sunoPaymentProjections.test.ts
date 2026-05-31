import { describe, expect, it } from 'vitest'
import {
  projectCdrPaymentFromSunoCsv,
  sunoCsvPaymentTransactionTypeToKey,
} from '../sunoPaymentProjections'
import type { SunoCsvPaymentPayload } from '../sunoPaymentsCsvParser'

const basePayload: SunoCsvPaymentPayload = {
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
  qbo_id: null,
  sync_status: null,
  occurrence: 1,
  occurrence_key: 'abc:1',
}

describe('sunoCsvPaymentTransactionTypeToKey', () => {
  it('maps known transaction types', () => {
    expect(sunoCsvPaymentTransactionTypeToKey('Payment')).toBe('payment')
    expect(sunoCsvPaymentTransactionTypeToKey('Refund')).toBe('refund')
    expect(sunoCsvPaymentTransactionTypeToKey('Credit Payment')).toBe('credit_payment')
  })
})

describe('projectCdrPaymentFromSunoCsv', () => {
  it('projects payment fields and FK refs', () => {
    const projected = projectCdrPaymentFromSunoCsv(basePayload, {
      patientId: 1,
      invoiceId: '10',
      lineItemId: '20',
      locationId: 3,
      staffEhrUserId: 4,
    })
    expect(projected.ehrId).toBe('ch_test')
    expect(projected.amountCents).toBe('4900')
    expect(projected.transactionType).toBe('payment')
    expect(projected.patientId).toBe(1)
    expect(projected.invoiceId).toBe('10')
    expect(projected.lineItemId).toBe('20')
    expect(projected.clinicName).toBe('Springfield')
    expect(projected.paidAt).toBeInstanceOf(Date)
  })

  it('preserves negative refund cents', () => {
    const projected = projectCdrPaymentFromSunoCsv(
      { ...basePayload, amount_cents: -4900, transaction_type: 'Refund' },
      {
        patientId: 1,
        invoiceId: null,
        lineItemId: null,
        locationId: null,
        staffEhrUserId: null,
      },
    )
    expect(projected.amountCents).toBe('-4900')
    expect(projected.transactionType).toBe('refund')
  })
})
