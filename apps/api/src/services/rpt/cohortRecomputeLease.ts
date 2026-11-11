import { generateSlug } from '@quiver/types'
import type { DataSource } from 'typeorm'
import {
  acquireCohortRecomputeLock,
  CohortFenceLostError,
  releaseCohortRecomputeLock,
  renewCohortRecomputeLock,
} from './cohortRecomputeLock'
import {
  COHORT_RECOMPUTE_LOCK_RENEW_MS,
  COHORT_RECOMPUTE_RENEW_LOST_AFTER_MS,
  COHORT_RECOMPUTE_RUNNING_TTL_MS,
  instantMs,
  scheduleCohortRenew,
} from './cohortRecomputeClock'

export type CohortLease = {
  holder: string
  throwIfStopped: () => void
  /** Immediate renew. False means the hold was already gone. */
  confirmHeld: () => Promise<boolean>
}

/**
 * Acquire (unless the caller already holds the lock), renew, and release.
 * A supplied holder skips acquire. `deferRelease` leaves the row for the caller.
 */
export async function withCohortRecomputeLease<T>(input: {
  dataSource: DataSource
  orgId: number
  holder?: string
  deferRelease?: boolean
  throwIfLostLease?: () => void
  run: (lease: CohortLease) => Promise<T>
}): Promise<{ acquired: true; result: T } | { acquired: false }> {
  let holder = input.holder
  if (holder == null) {
    holder = generateSlug()
    const acquired = await acquireCohortRecomputeLock(
      input.dataSource,
      input.orgId,
      holder,
      COHORT_RECOMPUTE_RUNNING_TTL_MS,
    )
    if (!acquired) return { acquired: false }
  }
  const held = holder

  let lost = false
  let lastSuccessMs = instantMs()
  const markLostFromRenew = (ok: boolean): void => {
    if (!ok) lost = true
    else lastSuccessMs = instantMs()
  }
  const renew = async (): Promise<boolean> => {
    try {
      const ok = await renewCohortRecomputeLock(input.dataSource, input.orgId, held)
      markLostFromRenew(ok)
      return ok
    } catch {
      if (instantMs() - lastSuccessMs > COHORT_RECOMPUTE_RENEW_LOST_AFTER_MS) {
        lost = true
      }
      return !lost
    }
  }
  const stopTimer = scheduleCohortRenew(() => {
    void renew()
  }, COHORT_RECOMPUTE_LOCK_RENEW_MS)
  const lease: CohortLease = {
    holder: held,
    throwIfStopped: () => {
      input.throwIfLostLease?.()
      if (lost) throw new CohortFenceLostError()
    },
    confirmHeld: async () => {
      const ok = await renewCohortRecomputeLock(input.dataSource, input.orgId, held)
      markLostFromRenew(ok)
      return ok
    },
  }
  try {
    const result = await input.run(lease)
    return { acquired: true, result }
  } finally {
    stopTimer()
    if (input.deferRelease !== true) {
      await releaseCohortRecomputeLock(input.dataSource, input.orgId, held)
    }
  }
}
