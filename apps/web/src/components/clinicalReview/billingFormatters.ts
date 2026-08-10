import { formatDate, formatUsdFromCents } from '@/lib/format'

export function formatBillingDate(iso: string | null): string {
  if (iso == null) return '—'
  return formatDate(iso)
}

/** @deprecated Prefer {@link formatUsdFromCents} from `@/lib/format`. */
export function formatBillingCents(cents: string | null): string {
  return formatUsdFromCents(cents)
}

/** @deprecated Prefer {@link formatUsdFromCents} from `@/lib/format` (sign is always preserved). */
export function formatSignedBillingCents(cents: string | null): string {
  return formatUsdFromCents(cents)
}

const INVOICE_STATUS_LABELS: Record<string, string> = {
  completed: 'Completed',
  ready_to_bill: 'Ready To Bill',
  draft: 'Draft',
  in_billing: 'In Billing',
  canceled: 'Canceled',
}

export function formatInvoiceStatus(status: string | null): string {
  if (status == null) return '—'
  return INVOICE_STATUS_LABELS[status] ?? status
}

export function formatPaymentSource(
  paymentSourceName: string | null,
  paymentSource: string | null,
): string {
  if (paymentSourceName != null && paymentSourceName.length > 0) return paymentSourceName
  if (paymentSource != null && paymentSource.length > 0) return paymentSource
  return '—'
}

const TRANSACTION_TYPE_LABELS: Record<string, string> = {
  payment: 'Payment',
  refund: 'Refund',
  credit_payment: 'Credit Payment',
}

export function formatTransactionType(type: string | null): string {
  if (type == null) return '—'
  return TRANSACTION_TYPE_LABELS[type] ?? type.replace(/_/g, ' ')
}
