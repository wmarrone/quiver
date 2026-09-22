export function addCents(left: string, right: string): string {
  const a = Number.parseInt(left, 10)
  const b = Number.parseInt(right, 10)
  const safeA = Number.isFinite(a) ? a : 0
  const safeB = Number.isFinite(b) ? b : 0
  return String(safeA + safeB)
}

/** Same-month delivered plus signed adjustments. Do not take abs. */
export function netDeliveredCents(deliveredCents: string, adjustmentCents: string): string {
  return addCents(deliveredCents, adjustmentCents)
}
