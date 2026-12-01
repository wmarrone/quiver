export const WATCHDOG_RELEASE_TIMEOUT_MS = 5_000
export const WATCHDOG_FAILURE_LOG_LINE = '[cdr-harvest] Failed: visit-window hard-exit watchdog expired'
export const HARVEST_SHUTDOWN_ERROR_LOG_LINE = '[cdr-harvest] Shutdown error'

/**
 * Runs every best-effort shutdown release step (plus optional close/teardown) without
 * letting one failed step block sibling lock releases, then rethrows if any step failed
 * so callers never silently swallow a failed lease release on shutdown (RD247C2-1).
 */
export async function runBestEffortLeaseRelease(
  releaseTasks: readonly (() => Promise<unknown>)[],
  close?: () => Promise<unknown>,
): Promise<void> {
  const outcomes = await Promise.allSettled(
    releaseTasks.map((task) => Promise.resolve().then(task)),
  )
  const errors: unknown[] = []
  for (const outcome of outcomes) {
    if (outcome.status === 'rejected') {
      errors.push(outcome.reason)
    }
  }
  if (close != null) {
    try {
      await close()
    } catch (err) {
      errors.push(err)
    }
  }
  if (errors.length === 1) {
    throw errors[0]
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, `${errors.length} lease release/shutdown steps failed`)
  }
}

export type HardExitWatchdogDeps = {
  release: () => Promise<void>
  exit: (code: number) => void
  logError?: (message: string, err?: unknown) => void
  timeoutMs?: number
}

/**
 * Watchdog handler for the visit-window 285 s hard-exit timer (RD247C1-2, Bob 2, RD247C2-1).
 * Emits the paging failure line, runs a best-effort release of the tick lock and any held
 * practice leases bounded by a short timeout (so a hung DB never blocks exit), logs any
 * failed or timed-out release using the existing `[cdr-harvest] Shutdown error` form, and
 * exits 1.
 */
export function createVisitWindowHardExitHandler(
  deps: HardExitWatchdogDeps,
): () => Promise<void> {
  const timeoutMs = deps.timeoutMs ?? WATCHDOG_RELEASE_TIMEOUT_MS
  const logError =
    deps.logError ??
    ((message: string, err?: unknown) => {
      if (err === undefined) console.error(message)
      else console.error(message, err)
    })
  let triggered = false

  return async () => {
    if (triggered) return
    triggered = true
    logError(WATCHDOG_FAILURE_LOG_LINE)

    let timer: ReturnType<typeof setTimeout> | null = null
    let timedOut = false
    const releasePromise = Promise.resolve()
      .then(() => deps.release())
      .catch((err: unknown) => {
        if (!timedOut) {
          logError(HARVEST_SHUTDOWN_ERROR_LOG_LINE, err)
        }
      })

    const timeoutPromise = new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        timedOut = true
        logError(
          HARVEST_SHUTDOWN_ERROR_LOG_LINE,
          new Error(`Lease release timed out after ${timeoutMs}ms`),
        )
        resolve()
      }, timeoutMs)
    })

    try {
      await Promise.race([releasePromise, timeoutPromise])
    } finally {
      if (timer != null) clearTimeout(timer)
      deps.exit(1)
    }
  }
}
