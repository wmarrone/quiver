import { NOAH_ES_RETRY_AFTER_CAP_MS } from './noahEsEventConstants'

export type NoahEsFetchClass = 'forbidden' | 'other'

/** One counted event row. Consecutive and forbidden are counts, not identifiers. */
export type NoahEsBreakerTally = {
  counted: number
  forbidden: number
  consecutive: number
}

export function emptyNoahEsBreakerTally(): NoahEsBreakerTally {
  return { counted: 0, forbidden: 0, consecutive: 0 }
}

export function noteNoahEsEventFetch(
  tally: NoahEsBreakerTally,
  sample: NoahEsFetchClass,
): NoahEsBreakerTally {
  const forbidden = sample === 'forbidden'
  return {
    counted: tally.counted + 1,
    forbidden: tally.forbidden + (forbidden ? 1 : 0),
    consecutive: forbidden ? tally.consecutive + 1 : 0,
  }
}

/**
 * Five forbidden rows in a row, or more than half once ten rows are counted.
 * Five of ten does not trip.
 */
export function noahEsForbiddenBreakerTripped(tally: NoahEsBreakerTally): boolean {
  if (tally.consecutive >= 5) return true
  return tally.counted >= 10 && tally.forbidden * 2 > tally.counted
}

export function noahEsBreakerAvailableAt(now: Date): Date {
  return new Date(now.getTime() + NOAH_ES_RETRY_AFTER_CAP_MS)
}
