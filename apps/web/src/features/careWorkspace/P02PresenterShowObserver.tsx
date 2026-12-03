import { P02_UNAIDED_RESULTS_SCREEN_ID } from '@quiver/care-presenter'
import { useEffect, useRef } from 'react'
import { usePresenter } from '@/features/presenter'
import { useApiClient } from '@/providers/ApiClientProvider'
import { unaidedResultsStore, type UnaidedResultsStore } from './unaidedResultsStore'

export interface P02PresenterShowObserverProps {
  /** Test seam for injecting a local store instance. */
  store?: UnaidedResultsStore
}

/**
 * Triggers a fresh unaided-results fetch whenever P02 (`p02-unaided-results`) becomes the live
 * wall screen on an open presenter session (QVR-224 / FLO224-5). Mounted under
 * `StaffPresenterProvider` so QVR-268's presenter provider stays completely screen-agnostic.
 */
export function P02PresenterShowObserver({
  store = unaidedResultsStore,
}: P02PresenterShowObserverProps) {
  const client = useApiClient()
  const { session, state } = usePresenter()
  const lastShownTokenRef = useRef<string | null>(null)

  useEffect(() => {
    const liveKey = state.liveScreenKey
    if (session == null || liveKey !== P02_UNAIDED_RESULTS_SCREEN_ID) {
      lastShownTokenRef.current = null
      return
    }
    const token = `${session.nonce}::${session.visitSlug}::${liveKey}`
    if (lastShownTokenRef.current === token) return
    lastShownTokenRef.current = token
    void store.refreshForSession({
      patientSlug: session.patientSlug,
      visitSlug: session.visitSlug,
      xOrgContext: session.xOrgContext,
      client,
    })
  }, [client, session, state.liveScreenKey, store])

  return null
}
