import { EXCLUDED_INVOICE_STATUSES } from '@quiver/definitions'

/**
 * Inbound payments sitting on a live draft invoice. Draft is excluded from
 * countable invoices on purpose, so collected and refunds skip it while the
 * draft-payments figure still sees it.
 */
export function draftInvoiceWhere(invoiceAlias = 'invoice'): string {
  return `(${invoiceAlias}.deactivated_at IS NULL AND ${invoiceAlias}.status = 'draft')`
}

/**
 * Outer scan for the collected family. Draft invoices stay in so draft payments
 * can be summed; canceled invoices stay out. Collected and refunds then apply
 * countableInvoiceSql inside the sum.
 */
export function collectedFamilyScanInvoiceWhere(invoiceAlias = 'invoice'): string {
  const canceledOnly = EXCLUDED_INVOICE_STATUSES.filter((status) => status !== 'draft')
  const list = canceledOnly.map((status) => `'${status}'`).join(', ')
  return `(${invoiceAlias}.deactivated_at IS NULL AND (${invoiceAlias}.status IS NULL OR ${invoiceAlias}.status NOT IN (${list})))`
}
