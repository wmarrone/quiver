import { ApiError } from '@quiver/api-client'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { clearAllClinicalPracticeStorage } from '@/lib/clinicalPracticeStorage'
import { resetAllQueries } from '@/lib/resetAppState'
import { DEFAULT_TOKEN_EXPIRES_IN_SECONDS, nextRefreshDelayMs } from '@/lib/sessionKeepAlive'
import { useApiClient } from '@/providers/ApiClientProvider'

const MIN_RETRY_DELAY_MS = 60_000

/**
 * While the SPA has an authenticated session, silently call
 * `POST /auth/token/refresh` on a timer. Combined with API `rolling: true`,
 * this keeps the Express session cookie alive during active use and rotates
 * the server-stored Cognito refresh token before Cognito access lifetime elapses.
 *
 * On 401, clears the full React Query cache (including PHI) so
 * {@link ProtectedRoute} sends the user back to sign-in without stale data.
 * Transient errors retry after a short delay.
 */
export function useSessionKeepAlive(enabled: boolean): void {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const inFlight = useRef(false)

  useEffect(() => {
    if (!enabled) return

    let timer: ReturnType<typeof setTimeout> | undefined
    let cancelled = false

    const clearTimer = () => {
      if (timer != null) {
        clearTimeout(timer)
        timer = undefined
      }
    }

    const schedule = (delayMs: number) => {
      clearTimer()
      timer = setTimeout(() => {
        void runRefresh()
      }, delayMs)
    }

    const runRefresh = async () => {
      if (cancelled || inFlight.current) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        schedule(nextRefreshDelayMs(DEFAULT_TOKEN_EXPIRES_IN_SECONDS))
        return
      }

      inFlight.current = true
      try {
        const result = await client.auth.refresh()
        if (cancelled) return
        schedule(nextRefreshDelayMs(result.expiresIn ?? DEFAULT_TOKEN_EXPIRES_IN_SECONDS))
      } catch (e) {
        if (cancelled) return
        if (e instanceof ApiError && e.status === 401) {
          clearAllClinicalPracticeStorage()
          await resetAllQueries(queryClient, 'session_expired')
          return
        }
        // Network / 5xx — retry sooner without forcing sign-out.
        schedule(MIN_RETRY_DELAY_MS)
      } finally {
        inFlight.current = false
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void runRefresh()
      }
    }

    schedule(nextRefreshDelayMs(DEFAULT_TOKEN_EXPIRES_IN_SECONDS))
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      clearTimer()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, client, queryClient])
}
