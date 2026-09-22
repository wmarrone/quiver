import { SUNO_FEED_KINDS } from '@quiver/types'
import { ORG_INGEST_LEASE_MS } from '../orgIngestLease'

/**
 * Steady-state walker cap so weekday API residual still runs after a short file
 * pass. Ordinary ticks that hit this deadline still harvest residual.
 */
export const FEED_IMPORT_TICK_BUDGET_MS = 20 * 60 * 1000

/**
 * Import-pending drain: do not start residual API on the same Fargate task after
 * a long walker. ECS harvest `stopTimeout` is 30s — this is not SIGTERM drain.
 * The lease renews on heartbeat; this is a wall-clock cap from walker start.
 */
export const FEED_IMPORT_DRAIN_RESERVE_MS = 10 * 60 * 1000

export const FEED_IMPORT_DRAIN_BUDGET_MS = ORG_INGEST_LEASE_MS - FEED_IMPORT_DRAIN_RESERVE_MS

export function feedImportBudgetMs(drainUntilEmpty: boolean): number {
  return drainUntilEmpty ? FEED_IMPORT_DRAIN_BUDGET_MS : FEED_IMPORT_TICK_BUDGET_MS
}

/**
 * Drain-only. Ordinary ticks pass `drainUntilEmpty: false` and always run residual
 * after a 20-minute walker stop.
 */
export function shouldSkipFeedDrainResidual(opts: {
  drainUntilEmpty: boolean
  budgetStopped: boolean
  walkerElapsedMs: number
}): boolean {
  if (!opts.drainUntilEmpty) return false
  return opts.budgetStopped || opts.walkerElapsedMs > FEED_IMPORT_TICK_BUDGET_MS
}

export const FEED_IMPORT_CHUNK_SIZE = 100

/** All eight nightly kinds, including `hearing_aid`. Sage / remap catalogs stay on the billing five / seven bulk kinds. */
export const FEED_DISPATCH_KINDS = SUNO_FEED_KINDS
export type FeedDispatchKind = (typeof FEED_DISPATCH_KINDS)[number]
