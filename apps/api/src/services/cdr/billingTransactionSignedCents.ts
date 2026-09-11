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
