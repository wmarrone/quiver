import type { CdrInvoice } from '../../../entities/CdrInvoice'
import type { CdrLineItem } from '../../../entities/CdrLineItem'
import { parseSunoCsvDateToUtcDate } from './sunoCsvValueParsers'
import {
  lineEhrIdForCsvLine,
  type SunoCsvInvoicePayload,
  type SunoCsvLinePayload,
} from './sunoLineItemsCsvParser'

const SUNO_CSV_INVOICE_STATUS_TO_KEY: Readonly<Record<string, string>> = {
  Completed: 'completed',
  'Ready To Bill': 'ready_to_bill',
  Draft: 'draft',
  'In Billing': 'in_billing',
  Canceled: 'canceled',
}

export function sunoCsvInvoiceStatusToKey(rawStatus: string): string | null {
  return SUNO_CSV_INVOICE_STATUS_TO_KEY[rawStatus] ?? null
}

export function projectCdrInvoiceFromSunoCsv(payload: SunoCsvInvoicePayload): Partial<CdrInvoice> {
  const totalCents = payload.lines.reduce((sum, line) => sum + (line.line_total_cents ?? 0), 0)
  return {
    ehrId: payload.id,
    issuedAt: parseSunoCsvDateToUtcDate(payload.service_date) ?? null,
    totalAmountCents: String(totalCents),
    currency: 'USD',
    status: sunoCsvInvoiceStatusToKey(payload.status) ?? payload.status.toLowerCase(),
    deactivatedAt: null,
  }
}

export function projectCdrLineItemFromSunoCsv(
  invoiceNo: string,
  line: SunoCsvLinePayload,
): Partial<CdrLineItem> {
  return {
    ehrId: lineEhrIdForCsvLine(invoiceNo, line),
    description: line.item,
    quantity: line.quantity,
    unitAmountCents: line.unit_price_cents != null ? String(line.unit_price_cents) : null,
    totalAmountCents: line.line_total_cents != null ? String(line.line_total_cents) : null,
    deactivatedAt: null,
  }
}

export function sumInvoiceLineTotalsCents(payload: SunoCsvInvoicePayload): number {
  return payload.lines.reduce((sum, line) => sum + (line.line_total_cents ?? 0), 0)
}
