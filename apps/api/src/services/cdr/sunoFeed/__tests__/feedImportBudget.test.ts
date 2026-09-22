import { describe, expect, it } from 'vitest'
import { ORG_INGEST_LEASE_MS } from '../../orgIngestLease'
import {
  FEED_IMPORT_DRAIN_BUDGET_MS,
  FEED_IMPORT_DRAIN_RESERVE_MS,
  FEED_IMPORT_TICK_BUDGET_MS,
  feedImportBudgetMs,
  shouldSkipFeedDrainResidual,
} from '../feedImportConstants'

describe('feedImportBudgetMs', () => {
  it('keeps 20 minutes for ordinary ticks and the lease-minus-reserve drain budget', () => {
    expect(FEED_IMPORT_TICK_BUDGET_MS).toBe(20 * 60 * 1000)
    expect(feedImportBudgetMs(false)).toBe(FEED_IMPORT_TICK_BUDGET_MS)
    expect(FEED_IMPORT_DRAIN_BUDGET_MS).toBe(ORG_INGEST_LEASE_MS - FEED_IMPORT_DRAIN_RESERVE_MS)
    expect(feedImportBudgetMs(true)).toBe(FEED_IMPORT_DRAIN_BUDGET_MS)
    expect(feedImportBudgetMs(true)).toBeGreaterThan(FEED_IMPORT_TICK_BUDGET_MS)
  })
})

describe('shouldSkipFeedDrainResidual', () => {
  it('never skips residual on an ordinary tick even when the walker budget-stops', () => {
    expect(
      shouldSkipFeedDrainResidual({
        drainUntilEmpty: false,
        budgetStopped: true,
        walkerElapsedMs: FEED_IMPORT_TICK_BUDGET_MS,
      }),
    ).toBe(false)
  })

  it('runs residual after a short wait-only drain walker', () => {
    expect(
      shouldSkipFeedDrainResidual({
        drainUntilEmpty: true,
        budgetStopped: false,
        walkerElapsedMs: 2_000,
      }),
    ).toBe(false)
  })

  it('skips residual after a long drain walker, wait-only or empty', () => {
    expect(
      shouldSkipFeedDrainResidual({
        drainUntilEmpty: true,
        budgetStopped: false,
        walkerElapsedMs: FEED_IMPORT_TICK_BUDGET_MS + 1,
      }),
    ).toBe(true)
  })

  it('skips residual when 6a or the candidate loop budget-stops', () => {
    expect(
      shouldSkipFeedDrainResidual({
        drainUntilEmpty: true,
        budgetStopped: true,
        walkerElapsedMs: 1_000,
      }),
    ).toBe(true)
  })

  it('runs residual when a drain walker empties within 20 minutes', () => {
    expect(
      shouldSkipFeedDrainResidual({
        drainUntilEmpty: true,
        budgetStopped: false,
        walkerElapsedMs: FEED_IMPORT_TICK_BUDGET_MS,
      }),
    ).toBe(false)
  })
})
