import { describe, expect, it } from 'vitest'
import { applyCloseReversals, zeroCloseReversals } from '../vcpPlannerCloseReversalApply'
import { computeAverageTransactionPriceActual } from '../vcpPlannerAverageTransactionPriceActuals'

describe('applyCloseReversals', () => {
  const base = {
    closeClosedCount: 4,
    tnsCount: 2,
    opportunisticOppClosedCount: 3,
    repurchasedCount: 5,
    channelBookedTpaClosedCount: 6,
    channelBookedTpaSoldPrivateCount: 1,
    channelBookedPrivateSoldTpaCount: 2,
  }

  it('subtracts a new-patient reversal from closes and adds it to tested-not-sold', () => {
    const next = applyCloseReversals(base, {
      ...zeroCloseReversals(),
      closeReversalNewCount: 1,
    })
    expect(next.closeClosedCount).toBe(3)
    expect(next.tnsCount).toBe(3)
    expect(next.repurchasedCount).toBe(5)
  })

  it('subtracts a repurchase reversal without adding tested-not-sold', () => {
    const next = applyCloseReversals(base, {
      ...zeroCloseReversals(),
      closeReversalRepurchaseCount: 2,
    })
    expect(next.repurchasedCount).toBe(3)
    expect(next.tnsCount).toBe(2)
  })

  it('adjusts both booked-and-billed cross counts', () => {
    const next = applyCloseReversals(base, {
      ...zeroCloseReversals(),
      closeReversalBookedTpaBilledPrivateCount: 1,
      closeReversalBookedPrivateBilledTpaCount: 1,
    })
    expect(next.channelBookedTpaSoldPrivateCount).toBe(0)
    expect(next.channelBookedPrivateSoldTpaCount).toBe(1)
    expect(next.closeClosedCount).toBe(4)
  })

  it('keeps closes plus tested-not-sold equal to the unadjusted total', () => {
    const next = applyCloseReversals(base, {
      ...zeroCloseReversals(),
      closeReversalNewCount: 3,
    })
    expect(next.closeClosedCount + next.tnsCount).toBe(base.closeClosedCount + base.tnsCount)
  })

  it('does not clamp a month that has only reversals', () => {
    const next = applyCloseReversals(
      { ...base, closeClosedCount: 0 },
      { ...zeroCloseReversals(), closeReversalNewCount: 1 },
    )
    expect(next.closeClosedCount).toBe(-1)
  })
})

describe('computeAverageTransactionPriceActual', () => {
  it('rounds the pooled share once, at the end', () => {
    expect(computeAverageTransactionPriceActual(250000, 1.5)).toBe(1667)
  })

  it('is null when the pooled share is not positive', () => {
    expect(computeAverageTransactionPriceActual(100, 0)).toBeNull()
    expect(computeAverageTransactionPriceActual(100, -1)).toBeNull()
  })
})
