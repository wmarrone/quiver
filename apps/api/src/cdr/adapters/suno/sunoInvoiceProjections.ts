import type { CdrInvoice } from '../../../entities/CdrInvoice'
import type { CdrLineItem } from '../../../entities/CdrLineItem'
import { sunoProductSubtypeLabelToCode, sunoProductTypeLabelToCode } from './sunoCodeSets'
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

function centsOrNull(value: number | null | undefined): string | null {
  return value != null ? String(value) : null
}

export function projectCdrInvoiceFromSunoCsv(payload: SunoCsvInvoicePayload): Partial<CdrInvoice> {
  const totalCents = payload.lines.reduce((sum, line) => sum + (line.line_total_cents ?? 0), 0)
  return {
    ehrId: payload.id,
    issuedAt: parseSunoCsvDateToUtcDate(payload.service_date) ?? null,
    totalAmountCents: String(totalCents),
    currency: 'USD',
    status: sunoCsvInvoiceStatusToKey(payload.status) ?? payload.status.toLowerCase(),
    clinicName: payload.clinic,
    staffName: payload.staff,
    paymentSource: payload.payment_source,
    paymentSourceName: payload.payment_source_name,
    managedCarePlan: payload.managed_care_plan,
    insurancePolicy: payload.insurance_policy,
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
    typeCode: sunoProductTypeLabelToCode(line.type),
    subtypeCode: sunoProductSubtypeLabelToCode(line.subtype),
    cptCode: line.cpt_code,
    quantity: line.quantity,
    unitAmountCents: centsOrNull(line.unit_price_cents),
    totalAmountCents: centsOrNull(line.line_total_cents),
    taxable: line.taxable,
    taxRate: line.tax_rate,
    taxableAmountCents: centsOrNull(line.taxable_amount_cents),
    lineTaxCents: centsOrNull(line.line_tax_cents),
    costCents: centsOrNull(line.cost_cents),
    lineAmountPaidCents: centsOrNull(line.line_amount_paid_cents),
    lineAmountAdjustedCents: centsOrNull(line.line_amount_adjusted_cents),
    lineAmountReturnedCents: centsOrNull(line.line_returned_amount_cents),
    returnedAt: line.returned_at != null ? parseSunoCsvDateToUtcDate(line.returned_at) : null,
    exchangedAt: line.exchanged_at != null ? parseSunoCsvDateToUtcDate(line.exchanged_at) : null,
    deliveredAt: line.delivered_at != null ? parseSunoCsvDateToUtcDate(line.delivered_at) : null,
    serialNumber: line.serial_number,
    tier: line.tier,
    referralSource: line.referral_source,
    subReferralSource: line.sub_referral_source,
    deactivatedAt: null,
  }
}

export function sumInvoiceLineTotalsCents(payload: SunoCsvInvoicePayload): number {
  return payload.lines.reduce((sum, line) => sum + (line.line_total_cents ?? 0), 0)
}
