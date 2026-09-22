import type { CdrPayment } from '../../../entities/CdrPayment'
import { parseSunoCsvDateToUtcDate } from './sunoCsvValueParsers'
import { paymentEhrIdForCsvRow, type SunoCsvPaymentPayload } from './sunoPaymentsCsvParser'

const SUNO_CSV_PAYMENT_TRANSACTION_TYPE_TO_KEY: Readonly<Record<string, string>> = {
  Payment: 'payment',
  Refund: 'refund',
  'Credit Payment': 'credit_payment',
}

export function sunoCsvPaymentTransactionTypeToKey(raw: string | null): string | null {
  if (raw == null || raw.length === 0) return null
  return SUNO_CSV_PAYMENT_TRANSACTION_TYPE_TO_KEY[raw] ?? raw.toLowerCase().replace(/\s+/g, '_')
}

function centsOrNull(value: number | null | undefined): string | null {
  return value != null ? String(value) : null
}

/** Declared UI-report field set. Future feed-owned columns must not be in this list. */
export const CDR_PAYMENT_UI_REPORT_FIELDS = [
  'ehrId',
  'patientId',
  'invoiceId',
  'lineItemId',
  'locationId',
  'staffEhrUserId',
  'clinicName',
  'staffName',
  'paidAt',
  'amountCents',
  'transactionType',
  'paymentMethod',
  'payerType',
  'insurer',
  'managedCarePlan',
  'chargeId',
  'saleTaxableTotalCents',
  'saleNonTaxableTotalCents',
  'saleTotalTaxCents',
  'saleTotalCents',
  'saleReturnsTotalCents',
  'saleUnpaidTotalTaxRemainingCents',
  'deactivatedAt',
] as const satisfies readonly (keyof CdrPayment)[]

export function applyCdrPaymentUiReportFields(
  existing: CdrPayment,
  incoming: Partial<CdrPayment>,
): void {
  for (const key of CDR_PAYMENT_UI_REPORT_FIELDS) {
    if (key in incoming) {
      ;(existing as unknown as Record<string, unknown>)[key] = incoming[key]
    }
  }
}

export function projectCdrPaymentFromSunoCsv(
  payload: SunoCsvPaymentPayload,
  refs: {
    patientId: number
    invoiceId: string | null
    lineItemId: string | null
    locationId: number | null
    staffEhrUserId: number | null
  },
): Partial<CdrPayment> {
  return {
    ehrId: paymentEhrIdForCsvRow(payload),
    patientId: refs.patientId,
    invoiceId: refs.invoiceId,
    lineItemId: refs.lineItemId,
    locationId: refs.locationId,
    staffEhrUserId: refs.staffEhrUserId,
    clinicName: payload.clinic,
    staffName: payload.staff,
    paidAt: payload.date != null ? parseSunoCsvDateToUtcDate(payload.date) : null,
    amountCents: centsOrNull(payload.amount_cents),
    transactionType: sunoCsvPaymentTransactionTypeToKey(payload.transaction_type),
    paymentMethod: payload.payment_method,
    payerType: payload.payer_type,
    insurer: payload.insurer,
    managedCarePlan: payload.managed_care_plan,
    chargeId: payload.charge_id,
    saleTaxableTotalCents: centsOrNull(payload.sale_taxable_total_cents),
    saleNonTaxableTotalCents: centsOrNull(payload.sale_non_taxable_total_cents),
    saleTotalTaxCents: centsOrNull(payload.sale_total_tax_cents),
    saleTotalCents: centsOrNull(payload.sale_total_cents),
    saleReturnsTotalCents: centsOrNull(payload.sale_returns_total_cents),
    saleUnpaidTotalTaxRemainingCents: centsOrNull(payload.sale_unpaid_total_tax_remaining_cents),
    deactivatedAt: null,
  }
}
