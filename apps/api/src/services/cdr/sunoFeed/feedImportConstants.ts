import { SUNO_FEED_KINDS } from '@quiver/types'

/** Leave headroom under the 6h lease / SIGTERM for the API harvest after the walker. */
export const FEED_IMPORT_TICK_BUDGET_MS = 20 * 60 * 1000

export const FEED_IMPORT_CHUNK_SIZE = 100

/** All eight nightly kinds, including `hearing_aid`. Sage / remap catalogs stay on the billing five / seven bulk kinds. */
export const FEED_DISPATCH_KINDS = SUNO_FEED_KINDS
export type FeedDispatchKind = (typeof FEED_DISPATCH_KINDS)[number]
