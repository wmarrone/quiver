/**
 * Maps a Suno sale-items API `sale` field to `cdr_invoice.ehr_id`.
 * Confirmed: `sale` equals the invoice number shown in the Suno UI / CSV `Invoice No.`
 */
export function sunoSaleIdToInvoiceEhrId(sale: unknown): string | null {
  if (typeof sale === 'number' && Number.isFinite(sale)) {
    return String(sale)
  }
  if (typeof sale === 'string') {
    const trimmed = sale.trim()
    return trimmed.length > 0 ? trimmed : null
  }
  return null
}
