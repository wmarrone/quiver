import { createHash } from 'node:crypto'
import { canonicalizeJson } from './sunoPatientHashRecipe'
import type { SunoCsvPaymentPayload } from './sunoPaymentsCsvParser'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_PAYMENT_CSV_V1_HASH_VERSION = 1

export function buildSunoPaymentCsvV1HashInput(
  payload: SunoCsvPaymentPayload,
): Record<string, unknown> {
  return {
    invoice_number: payload.invoice_number,
    date: payload.date,
    clinic: payload.clinic,
    staff: payload.staff,
    supervising_provider: payload.supervising_provider,
    patient: { id: payload.patient.id },
    payer_type: payload.payer_type,
    insurer: payload.insurer,
    managed_care_plan: payload.managed_care_plan,
    payment_method: payload.payment_method,
    charge_id: payload.charge_id,
    tilled_payment_status: payload.tilled_payment_status,
    tilled_payout_id: payload.tilled_payout_id,
    payment_reference: payload.payment_reference,
    product_type: payload.product_type,
    product_subtype: payload.product_subtype,
    description: payload.description,
    transaction_type: payload.transaction_type,
    amount_cents: payload.amount_cents,
    sale_taxable_total_cents: payload.sale_taxable_total_cents,
    sale_non_taxable_total_cents: payload.sale_non_taxable_total_cents,
    sale_total_tax_cents: payload.sale_total_tax_cents,
    sale_total_cents: payload.sale_total_cents,
    sale_returns_total_cents: payload.sale_returns_total_cents,
    sale_unpaid_total_tax_remaining_cents: payload.sale_unpaid_total_tax_remaining_cents,
    qbo_id: payload.qbo_id,
    sync_status: payload.sync_status,
    occurrence: payload.occurrence,
  }
}

export function hashSunoPaymentCsvV1Payload(payload: SunoCsvPaymentPayload): {
  hashVersion: typeof SUNO_PAYMENT_CSV_V1_HASH_VERSION
  hashInput: Record<string, unknown>
  hex: string
} {
  const hashInput = buildSunoPaymentCsvV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_PAYMENT_CSV_V1_HASH_VERSION, hashInput, hex }
}

/** Slim capture stored in `cdr_source_capture.raw_payload` (no patient name PHI). */
export function buildSunoPaymentCsvSlimCapture(
  payload: SunoCsvPaymentPayload,
): SunoCsvPaymentPayload {
  return payload
}
