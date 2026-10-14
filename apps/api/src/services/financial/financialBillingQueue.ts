import { FINANCIAL_BILLING_QUEUE_STATUSES } from '@quiver/types'

export function isFinancialBillingQueueStatus(status: string | null | undefined): boolean {
  return (
    status != null && (FINANCIAL_BILLING_QUEUE_STATUSES as readonly string[]).includes(status)
  )
}

export type BillingQueueInvoiceRow = {
  locationId: number
  status: string | null
  invoiceId: string
  cents: number
}

export type BillingQueueLocationFold = {
  locationId: number
  invoiceCount: number
  invoicedCents: number
}

/**
 * Billing queue is ready_to_bill / in_billing grouped by location, not by day.
 * A completed invoice with unpaid balance is Collected vs Invoiced — drop it here
 * even if a looser query handed it in.
 */
export function foldBillingQueueByLocation(
  invoices: readonly BillingQueueInvoiceRow[],
): BillingQueueLocationFold[] {
  const byLoc = new Map<number, { invoiceIds: Set<string>; cents: number }>()
  for (const inv of invoices) {
    if (!isFinancialBillingQueueStatus(inv.status)) continue
    const cur = byLoc.get(inv.locationId) ?? { invoiceIds: new Set<string>(), cents: 0 }
    if (!cur.invoiceIds.has(inv.invoiceId)) {
      cur.invoiceIds.add(inv.invoiceId)
    }
    cur.cents += inv.cents
    byLoc.set(inv.locationId, cur)
  }
  return [...byLoc.entries()].map(([locationId, v]) => ({
    locationId,
    invoiceCount: v.invoiceIds.size,
    invoicedCents: v.cents,
  }))
}
