/**
 * SQL predicate: invoice is managed-care (TPA) when the invoice itself or a
 * linked payment has managed_care_plan set.
 *
 * Uses database column names (snake_case) so it works in both TypeORM raw
 * fragments and hand-written SQL.
 */
export function managedCareInvoiceCondition(invoiceAlias = 'invoice'): string {
  return `(
    ${invoiceAlias}.managed_care_plan IS NOT NULL
    OR EXISTS (
      SELECT 1 FROM cdr_payment payment
      WHERE payment.invoice_id = ${invoiceAlias}.id
        AND payment.org_id = ${invoiceAlias}.org_id
        AND payment.deactivated_at IS NULL
        AND payment.managed_care_plan IS NOT NULL
    )
  )`
}
