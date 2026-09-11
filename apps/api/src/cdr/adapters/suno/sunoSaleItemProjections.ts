import type { CdrLineItem } from '../../../entities/CdrLineItem'
import { isRecord } from './guards'
import { applyEhrTimestamps } from './sunoEhrTimestamps'

function decimalStringToCents(v: unknown): string | null {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null
    return String(Math.round(v * 100))
  }
  if (typeof v !== 'string' || v.trim().length === 0) return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return String(Math.round(n * 100))
}

function trimString(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length > 0 ? t : null
}

function parseIsoDateTime(v: unknown): Date | null {
  if (typeof v !== 'string' || v.length === 0) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Project a Suno `/v1/sale-items/` row into a partial `cdr_line_item`. */
export function projectCdrLineItemFromSunoSaleItemV1(payload: unknown): Partial<CdrLineItem> {
  if (!isRecord(payload)) return {}

  // Omit serial/tier/referral — Partner v1 does not carry them; writing null would wipe
  // CSV-populated columns if line identities are ever unified.
  const out: Partial<CdrLineItem> = {
    ehrId: payload.id != null ? String(payload.id) : null,
    description: trimString(payload.description),
    cptCode: trimString(payload.cpt_code),
    quantity: payload.quantity != null ? String(payload.quantity) : null,
    unitAmountCents: decimalStringToCents(payload.price),
    totalAmountCents: decimalStringToCents(payload.total),
    taxable: typeof payload.taxable === 'boolean' ? payload.taxable : null,
    taxRate: trimString(payload.tax_rate),
    lineTaxCents: decimalStringToCents(payload.tax_amount),
    patientResponsibilityCents: decimalStringToCents(payload.patient_responsibility),
    insurerResponsibilityCents: decimalStringToCents(payload.insurer_responsibility),
    billable: typeof payload.billable === 'boolean' ? payload.billable : null,
    returnedAt: parseIsoDateTime(payload.returned_at),
    exchangedAt: parseIsoDateTime(payload.exchanged_at),
    deliveredAt: parseIsoDateTime(payload.delivered_at),
  }

  applyEhrTimestamps(payload, out)
  return out
}
