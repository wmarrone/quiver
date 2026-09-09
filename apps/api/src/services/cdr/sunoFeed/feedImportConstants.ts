/** Leave headroom under the 6h lease / SIGTERM for the API harvest after the walker. */
export const FEED_IMPORT_TICK_BUDGET_MS = 20 * 60 * 1000

export const FEED_IMPORT_CHUNK_SIZE = 100

export const FEED_DISPATCH_KINDS = ['patient', 'appointment'] as const
export type FeedDispatchKind = (typeof FEED_DISPATCH_KINDS)[number]
