import type { DataSource } from 'typeorm'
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

/**
 * Rows still `running` go back to pending one minute out. The 403 rows are
 * already finished. This does not bump `attempt`.
 */
export async function backOffNoahEsForbiddenBreaker(
  dataSource: DataSource,
  input: {
    connectionId: number
    claimedBy: string
    runId: string
    now: Date
    tally: NoahEsBreakerTally
  },
): Promise<void> {
  await dataSource.query(
    `UPDATE noah_es_event
      SET status = 'pending',
          available_at = ?,
          heartbeat_at = NULL,
          claimed_by = NULL,
          run_id = NULL
      WHERE connection_id = ? AND status = 'running' AND claimed_by = ? AND run_id = ?`,
    [noahEsBreakerAvailableAt(input.now), input.connectionId, input.claimedBy, input.runId],
  )
  console.error(
    `[noah-es] event fetch forbidden breaker counted=${input.tally.counted} forbidden=${input.tally.forbidden}`,
  )
}
