import type { CarePresenterClientEndReason } from '@quiver/types'

/**
 * Lets code outside React (sign-out, org switch, act-as, the 401 handler, the cache wipe) end the
 * open presenter session before it changes who is signed in or which org is active (AC-78).
 * `PresenterProvider` registers the real function once it mounts.
 */
export type PresenterEnder = (reason: CarePresenterClientEndReason) => Promise<void>

export type PresenterReturnPathResolver = (session: {
  patientSlug: string
  visitSlug: string
}) => string

let ender: PresenterEnder | null = null
let activeXOrgContext: string | undefined = undefined
let returnPathResolver: PresenterReturnPathResolver | null = null

export function registerPresenterEnder(fn: PresenterEnder): () => void {
  ender = fn
  return () => {
    if (ender === fn) ender = null
  }
}

/**
 * Tracks the active presenter session's `X-Org-Context` so staff-only screen data sources reuse the
 * session's org header instead of reading stale route context (QVR-268).
 */
export function setActivePresenterXOrgContext(xOrgContext: string | undefined): void {
  activeXOrgContext = xOrgContext
}

export function getActivePresenterXOrgContext(): string | undefined {
  return activeXOrgContext
}

/**
 * Lets the staff presenter wrapper route "Return to patient" back to the Arrow Care visit
 * workspace when enabled, without coupling `PresenterProvider` to workspace routes.
 */
export function setPresenterReturnPathResolver(
  resolver: PresenterReturnPathResolver | null,
): () => void {
  returnPathResolver = resolver
  return () => {
    if (returnPathResolver === resolver) returnPathResolver = null
  }
}

export function resolvePresenterReturnPath(
  session: { patientSlug: string; visitSlug: string },
  fallback: string,
): string {
  return returnPathResolver?.(session) ?? fallback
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
