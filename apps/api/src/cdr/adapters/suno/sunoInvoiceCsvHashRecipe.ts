import { createHash } from 'node:crypto'
import { canonicalizeJson } from './sunoPatientHashRecipe'
import type { SunoCsvInvoicePayload, SunoCsvLinePayload } from './sunoLineItemsCsvParser'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_INVOICE_CSV_V1_HASH_VERSION = 1

function hashLineBaseKey(line: SunoCsvLinePayload): string {
  const input = {
    item: line.item,
    type: line.type,
    subtype: line.subtype,
    tier: line.tier,
    cpt_code: line.cpt_code,
    serial_number: line.serial_number,
    unit_price_cents: line.unit_price_cents,
    unit_discount_cents: line.unit_discount_cents,
    quantity: line.quantity,
    line_total_before_discount_cents: line.line_total_before_discount_cents,
    discount_amount_cents: line.discount_amount_cents,
    line_total_before_tax_cents: line.line_total_before_tax_cents,
    line_total_cents: line.line_total_cents,
    delivered_at: line.delivered_at,
    repair_warranty: line.repair_warranty,
    loss_damage_warranty: line.loss_damage_warranty,
    occurrence: line.occurrence,
  }
  const body = canonicalizeJson(input)
  return createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16)
}

function buildLineHashInput(line: SunoCsvLinePayload): Record<string, unknown> {
  return {
    line_key: hashLineBaseKey(line),
    occurrence: line.occurrence,
    item: line.item,
    type: line.type,
    subtype: line.subtype,
    tier: line.tier,
    cpt_code: line.cpt_code,
    serial_number: line.serial_number,
    unit_price_cents: line.unit_price_cents,
    unit_discount_cents: line.unit_discount_cents,
    quantity: line.quantity,
    line_total_before_discount_cents: line.line_total_before_discount_cents,
    discount_amount_cents: line.discount_amount_cents,
    line_total_before_tax_cents: line.line_total_before_tax_cents,
    line_total_cents: line.line_total_cents,
    delivered_at: line.delivered_at,
    repair_warranty: line.repair_warranty,
    loss_damage_warranty: line.loss_damage_warranty,
  }
}

export function buildSunoInvoiceCsvV1HashInput(
  payload: SunoCsvInvoicePayload,
): Record<string, unknown> {
  return {
    id: payload.id,
    service_date: payload.service_date,
    status: payload.status,
    clinic: payload.clinic,
    patient: { id: payload.patient.id },
    staff: payload.staff,
    payment_source: payload.payment_source,
    payment_source_name: payload.payment_source_name,
    managed_care_plan: payload.managed_care_plan,
    insurance_policy: payload.insurance_policy,
    lines: payload.lines.map((line) => buildLineHashInput(line)),
  }
}

export function hashSunoInvoiceCsvV1Payload(payload: SunoCsvInvoicePayload): {
  hashVersion: typeof SUNO_INVOICE_CSV_V1_HASH_VERSION
  hashInput: Record<string, unknown>
  hex: string
} {
  const hashInput = buildSunoInvoiceCsvV1HashInput(payload)
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_INVOICE_CSV_V1_HASH_VERSION, hashInput, hex }
}

/** Slim capture stored in `cdr_source_capture.raw_payload` (no patient name PHI). */
export function buildSunoInvoiceCsvSlimCapture(
  payload: SunoCsvInvoicePayload,
): SunoCsvInvoicePayload {
  return payload
}
