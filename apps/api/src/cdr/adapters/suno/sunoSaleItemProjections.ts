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

/** Project a Suno `/v1/sale-items/` row into a partial `cdr_line_item`. */
export function projectCdrLineItemFromSunoSaleItemV1(payload: unknown): Partial<CdrLineItem> {
  if (!isRecord(payload)) return {}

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
    deactivatedAt: null,
  }

  applyEhrTimestamps(payload, out)
  return out
}
