/**
 * Invoice-net direction. Payment list/detail show stored cents plus a badge.
 * Adjustments are not this helper.
 */
export function billingTransactionSignedCents(
  transactionType: string,
  amountCents: number,
): number {
  if (transactionType === 'payment') return amountCents
  if (transactionType === 'refund') return -Math.abs(amountCents)
  if (transactionType === 'credit_payment') return amountCents
  throw new Error(`billingTransactionSignedCents: unknown type=${transactionType}`)
}

/**
 * Same signs as `billingTransactionSignedCents` for a SQL `SUM`.
 * Unknown `transaction_type` values contribute 0 so one bad row cannot fail the
 * dashboard aggregate; the JS helper still throws on a per-row display path.
 */
export function billingTransactionSignedCentsSql(alias: string): string {
  return `CASE
    WHEN ${alias}.transaction_type = 'refund' THEN -ABS(CAST(${alias}.amount_cents AS SIGNED))
    WHEN ${alias}.transaction_type IN ('payment', 'credit_payment') THEN CAST(${alias}.amount_cents AS SIGNED)
    ELSE 0
  END`
}

/** Inbound cash only. Unknown types are 0 (SQL aggregate path). */
export function billingInboundCents(transactionType: string, amountCents: number): number {
  if (transactionType === 'payment' || transactionType === 'credit_payment') return amountCents
  return 0
}

export function billingInboundCentsSql(alias: string): string {
  return `CASE
    WHEN ${alias}.transaction_type IN ('payment', 'credit_payment') THEN CAST(${alias}.amount_cents AS SIGNED)
    ELSE 0
  END`
}

/** Positive refund outflow. Magnitude matches `billingTransactionSignedCents` for refunds. */
export function billingRefundOutflowCents(transactionType: string, amountCents: number): number {
  if (transactionType === 'refund') return Math.abs(amountCents)
  return 0
}

export function billingRefundOutflowCentsSql(alias: string): string {
  return `CASE
    WHEN ${alias}.transaction_type = 'refund' THEN ABS(CAST(${alias}.amount_cents AS SIGNED))
    ELSE 0
  END`
}

export function namespacedPaymentEhrId(paymentId: string): string {
  return `payment:${paymentId}`
}

export function namespacedRefundEhrId(refundId: string): string {
  return `refund:${refundId}`
}

export function isFeedShapedLineEhrId(ehrId: string): boolean {
  return /^\d+$/.test(ehrId)
}

export function isSyntheticBillingEhrId(ehrId: string): boolean {
  return ehrId.includes(':')
}
