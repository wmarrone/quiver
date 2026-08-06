/** Default Cognito access-token lifetime claimed by `POST /auth/token/refresh`. */
export const DEFAULT_TOKEN_EXPIRES_IN_SECONDS = 3600

const MIN_REFRESH_DELAY_MS = 30_000
const MAX_REFRESH_DELAY_MS = 50 * 60_000

/**
 * Delay until the next silent Cognito refresh.
 * Refreshes at 75% of the claimed lifetime, clamped to [30s, 50m].
 */
export function nextRefreshDelayMs(expiresInSeconds: number): number {
  const lifetimeMs = Math.max(1, expiresInSeconds) * 1000
  return Math.min(
    Math.max(Math.floor(lifetimeMs * 0.75), MIN_REFRESH_DELAY_MS),
    MAX_REFRESH_DELAY_MS,
  )
}
