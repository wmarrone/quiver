export function formatBillingDate(iso: string | null): string {
  if (iso == null) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString()
}

export function formatBillingCents(cents: string | null): string {
  if (cents == null) return '—'
  const value = Number.parseInt(cents, 10)
  if (!Number.isFinite(value)) return '—'
  return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(
    value / 100,
  )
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

export function formatSignedBillingCents(cents: string | null): string {
  if (cents == null) return '—'
  const value = Number.parseInt(cents, 10)
  if (!Number.isFinite(value)) return '—'
  const formatted = new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: 'USD',
  }).format(Math.abs(value) / 100)
  return value < 0 ? `-${formatted}` : formatted
}
