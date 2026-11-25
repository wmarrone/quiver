import type { CarePresenterClientEndReason } from '@quiver/types'

/**
 * Lets code outside React (sign-out, org switch, act-as, the 401 handler, the cache wipe) end the
 * open presenter session before it changes who is signed in or which org is active (AC-78).
 * `PresenterProvider` registers the real function once it mounts.
 */
export type PresenterEnder = (reason: CarePresenterClientEndReason) => Promise<void>

let ender: PresenterEnder | null = null

export function registerPresenterEnder(fn: PresenterEnder): () => void {
  ender = fn
  return () => {
    if (ender === fn) ender = null
  }
}

/**
 * Ends the open session, if any: the wall is cleared at once and the server record is closed with
 * the given reason. Safe to call when nothing is open. Never throws, so a teardown path is never
 * blocked by a presenter failure.
 */
export async function endPresenterSessionNow(reason: CarePresenterClientEndReason): Promise<void> {
  try {
    await ender?.(reason)
  } catch {
    // The wall was already told to clear. The server finalizes an abandoned session on its own.
  }
}
