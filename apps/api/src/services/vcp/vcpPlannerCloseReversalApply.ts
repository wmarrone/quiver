import type { CloseReversalMonthRow } from '../metrics/closeReversal'

export type CloserLocationMonthRow = {
  locationId: number
  year: number
  month: number
  privateClosedCount: number
  tpaClosedCount: number
}

export type CloseReversalCounters = {
  closeReversalNewCount: number
  closeReversalOpportunisticCount: number
  closeReversalRepurchaseCount: number
  closeReversalBookedTpaCount: number
  closeReversalBookedTpaBilledPrivateCount: number
  closeReversalBookedPrivateBilledTpaCount: number
}

export type CloseReversalBase = {
  closeClosedCount: number
  tnsCount: number
  opportunisticOppClosedCount: number
  repurchasedCount: number
  channelBookedTpaClosedCount: number
  channelBookedTpaSoldPrivateCount: number
  channelBookedPrivateSoldTpaCount: number
}

/** Subtract return-month reversals from the raw close counts. Do not clamp. */
export function applyCloseReversals<T extends CloseReversalBase>(
  base: T,
  reversals: CloseReversalCounters,
): T {
  return {
    ...base,
    closeClosedCount: base.closeClosedCount - reversals.closeReversalNewCount,
    tnsCount: base.tnsCount + reversals.closeReversalNewCount,
    opportunisticOppClosedCount:
      base.opportunisticOppClosedCount - reversals.closeReversalOpportunisticCount,
    repurchasedCount: base.repurchasedCount - reversals.closeReversalRepurchaseCount,
    channelBookedTpaClosedCount:
      base.channelBookedTpaClosedCount - reversals.closeReversalBookedTpaCount,
    channelBookedTpaSoldPrivateCount:
      base.channelBookedTpaSoldPrivateCount - reversals.closeReversalBookedTpaBilledPrivateCount,
    channelBookedPrivateSoldTpaCount:
      base.channelBookedPrivateSoldTpaCount - reversals.closeReversalBookedPrivateBilledTpaCount,
  }
}

export function sumLocationReversals(
  rows: ReadonlyArray<{
    closeReversalNewCount: number
    closeReversalOpportunisticCount: number
    closeReversalRepurchaseCount: number
    closeReversalBookedTpaCount: number
    closeReversalBookedTpaBilledPrivateCount: number
    closeReversalBookedPrivateBilledTpaCount: number
  }>,
): CloseReversalCounters {
  const total = zeroCloseReversals()
  for (const row of rows) {
    total.closeReversalNewCount += row.closeReversalNewCount
    total.closeReversalOpportunisticCount += row.closeReversalOpportunisticCount
    total.closeReversalRepurchaseCount += row.closeReversalRepurchaseCount
    total.closeReversalBookedTpaCount += row.closeReversalBookedTpaCount
    total.closeReversalBookedTpaBilledPrivateCount += row.closeReversalBookedTpaBilledPrivateCount
    total.closeReversalBookedPrivateBilledTpaCount += row.closeReversalBookedPrivateBilledTpaCount
  }
  return total
}

export function zeroCloseReversals(): CloseReversalCounters {
  return {
    closeReversalNewCount: 0,
    closeReversalOpportunisticCount: 0,
    closeReversalRepurchaseCount: 0,
    closeReversalBookedTpaCount: 0,
    closeReversalBookedTpaBilledPrivateCount: 0,
    closeReversalBookedPrivateBilledTpaCount: 0,
  }
}

/**
 * Subtract return-month reversals from first-test-month closers.
 * A return month with no closer row stays in the series as a negative count.
 */
export function applyMonthlyCloserReversals(
  closers: readonly CloserLocationMonthRow[],
  reversals: readonly CloseReversalMonthRow[],
): CloserLocationMonthRow[] {
  const byKey = new Map<string, CloserLocationMonthRow>()
  for (const row of closers) {
    byKey.set(`${row.locationId}-${row.year}-${row.month}`, { ...row })
  }
  for (const reversal of reversals) {
    const key = `${reversal.locationId}-${reversal.returnYear}-${reversal.returnMonth}`
    const cell = byKey.get(key) ?? {
      locationId: reversal.locationId,
      year: reversal.returnYear,
      month: reversal.returnMonth,
      privateClosedCount: 0,
      tpaClosedCount: 0,
    }
    if (reversal.bookedChannel === 'private') cell.privateClosedCount -= reversal.count
    else cell.tpaClosedCount -= reversal.count
    byKey.set(key, cell)
  }
  return [...byKey.values()]
}
