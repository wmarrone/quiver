export const WATCHDOG_RELEASE_TIMEOUT_MS = 5_000
export const WATCHDOG_FAILURE_LOG_LINE = '[cdr-harvest] Failed: visit-window hard-exit watchdog expired'

export type HardExitWatchdogDeps = {
  release: () => Promise<void>
  exit: (code: number) => void
  logError?: (message: string, err?: unknown) => void
  timeoutMs?: number
}

/**
 * Watchdog handler for the visit-window 285 s hard-exit timer (RD247C1-2, Bob 2).
 * Emits the paging failure line, runs a best-effort release of the tick lock and any held
 * practice leases bounded by a short timeout (so a hung DB never blocks exit), and exits 1.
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
    try {
      await Promise.race([
        deps.release().catch((err: unknown) => {
          logError('[cdr-harvest] Watchdog lease release error', err)
        }),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, timeoutMs)
        }),
      ])
    } finally {
      if (timer != null) clearTimeout(timer)
      deps.exit(1)
    }
  }
}
