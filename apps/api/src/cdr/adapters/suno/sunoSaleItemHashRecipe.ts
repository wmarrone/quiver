import { createHash } from 'node:crypto'
import { isRecord } from './guards'
import { canonicalizeJson } from './sunoPatientHashRecipe'

/** Bump when the allowlist or nesting rules change (see `cdr_source_capture.hash_version`). */
export const SUNO_SALE_ITEM_V1_HASH_VERSION = 1

const HASH_ALLOWLIST = [
  'id',
  'sale',
  'service_date',
  'product',
  'description',
  'cpt_code',
  'quantity',
  'price',
  'discount',
  'taxable',
  'tax_rate',
  'tax_amount',
  'total',
  'patient_responsibility',
  'insurer_responsibility',
  'billable',
  'returned_at',
  'exchanged_at',
  'delivered_at',
] as const

export function buildSunoSaleItemV1HashInput(payload: unknown): Record<string, unknown> | null {
  if (!isRecord(payload)) return null
  const input: Record<string, unknown> = {}
  for (const key of HASH_ALLOWLIST) {
    if (payload[key] !== undefined) {
      input[key] = payload[key]
    }
  }
  return input
}

export function hashSunoSaleItemV1Payload(payload: unknown): {
  hashVersion: typeof SUNO_SALE_ITEM_V1_HASH_VERSION
  hashInput: Record<string, unknown>
  hex: string
} {
  const hashInput = buildSunoSaleItemV1HashInput(payload) ?? {}
  const body = canonicalizeJson(hashInput)
  const hex = createHash('sha256').update(JSON.stringify(body)).digest('hex')
  return { hashVersion: SUNO_SALE_ITEM_V1_HASH_VERSION, hashInput, hex }
}
