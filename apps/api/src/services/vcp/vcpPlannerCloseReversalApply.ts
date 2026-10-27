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
