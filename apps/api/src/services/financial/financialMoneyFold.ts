import type { FinancialLocationMoneyRow, FinancialMonthToDateTotals } from '@quiver/types'
import { addCents, ZERO_CENTS } from './financialCents'

export function emptyFinancialTotals(): FinancialMonthToDateTotals {
  return {
    invoicedCents: ZERO_CENTS,
    deliveredCents: ZERO_CENTS,
    deliveredUnverifiedCents: ZERO_CENTS,
    collectedCents: ZERO_CENTS,
    adjustmentCents: ZERO_CENTS,
  }
}

/** Practice total is the sum of the location rows already in the catalog (scoped prune happens first). */
export function sumFinancialLocationTotals(
  locations: readonly FinancialLocationMoneyRow[],
): FinancialMonthToDateTotals {
  return locations.reduce(
    (acc, row) => ({
      invoicedCents: addCents(acc.invoicedCents, row.invoicedCents),
      deliveredCents: addCents(acc.deliveredCents, row.deliveredCents),
      deliveredUnverifiedCents: addCents(acc.deliveredUnverifiedCents, row.deliveredUnverifiedCents),
      collectedCents: addCents(acc.collectedCents, row.collectedCents),
      adjustmentCents: addCents(acc.adjustmentCents, row.adjustmentCents),
    }),
    emptyFinancialTotals(),
  )
}
