import type { FinancialLocationMoneyRow, FinancialMonthToDateTotals } from '@quiver/types'
import { addCents, ZERO_CENTS } from './financialCents'

export function emptyFinancialTotals(): FinancialMonthToDateTotals {
  return {
    invoicedCents: ZERO_CENTS,
    deliveredCents: ZERO_CENTS,
    deliveredUnverifiedCents: ZERO_CENTS,
    collectedCents: ZERO_CENTS,
    adjustmentCents: ZERO_CENTS,
    draftPaymentsCents: ZERO_CENTS,
    refundsCents: ZERO_CENTS,
  }
}

export function addFinancialTotals(
  left: FinancialMonthToDateTotals,
  right: FinancialMonthToDateTotals,
): FinancialMonthToDateTotals {
  return {
    invoicedCents: addCents(left.invoicedCents, right.invoicedCents),
    deliveredCents: addCents(left.deliveredCents, right.deliveredCents),
    deliveredUnverifiedCents: addCents(
      left.deliveredUnverifiedCents,
      right.deliveredUnverifiedCents,
    ),
    collectedCents: addCents(left.collectedCents, right.collectedCents),
    adjustmentCents: addCents(left.adjustmentCents, right.adjustmentCents),
    draftPaymentsCents: addCents(left.draftPaymentsCents, right.draftPaymentsCents),
    refundsCents: addCents(left.refundsCents, right.refundsCents),
  }
}

/** Same-month delivered plus signed adjustments (write-offs typically negative). */
export function netDeliveredCents(deliveredCents: string, adjustmentCents: string): string {
  return addCents(deliveredCents, adjustmentCents)
}

/** Practice total is the sum of the location rows already in the catalog (scoped prune happens first). */
export function sumFinancialLocationTotals(
  locations: readonly FinancialLocationMoneyRow[],
): FinancialMonthToDateTotals {
  return locations.reduce(
    (acc, row) =>
      addFinancialTotals(acc, {
        invoicedCents: row.invoicedCents,
        deliveredCents: row.deliveredCents,
        deliveredUnverifiedCents: row.deliveredUnverifiedCents,
        collectedCents: row.collectedCents,
        adjustmentCents: row.adjustmentCents,
        draftPaymentsCents: ZERO_CENTS,
        refundsCents: ZERO_CENTS,
      }),
    emptyFinancialTotals(),
  )
}
