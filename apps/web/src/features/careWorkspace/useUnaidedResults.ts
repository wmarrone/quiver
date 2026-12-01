import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react'
import { useClinicalPhiQueryEnabled } from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import {
  EMPTY_UNAIDED_RESULTS_SNAPSHOT,
  unaidedResultsStore,
  type UnaidedResultsSnapshot,
  type UnaidedResultsStore,
} from './unaidedResultsStore'
import { useCareVisitWorkspaceGate } from './useCareVisitWorkspace'

export interface UseUnaidedResultsResult extends UnaidedResultsSnapshot {
  refresh: () => Promise<void>
  setPresentEarlierAudiogram: (next: boolean) => void
}

/**
 * Thin React subscription hook over the single `unaidedResultsStore` entry for
 * `(xOrgContext, patientSlug, visitSlug)` (QVR-224). Zero separate React Query cache.
 */
export function useUnaidedResults(
  patientSlug: string | undefined,
  visitSlug: string | undefined,
  store: UnaidedResultsStore = unaidedResultsStore,
): UseUnaidedResultsResult {
  const client = useApiClient()
  const clientRef = useRef(client)
  clientRef.current = client
  const { xOrgContext } = useOrgContext()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const gate = useCareVisitWorkspaceGate()

  const enabled =
    gate.enabled &&
    phiEnabled &&
    patientSlug != null &&
    patientSlug.length > 0 &&
    visitSlug != null &&
    visitSlug.length > 0

  const keyParams = useMemo(
    () => ({
      patientSlug: patientSlug ?? '',
      visitSlug: visitSlug ?? '',
      xOrgContext,
    }),
    [patientSlug, visitSlug, xOrgContext],
  )

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!enabled) return () => {}
      return store.subscribePanel({ ...keyParams, client: clientRef.current }, onStoreChange)
    },
    [enabled, keyParams, store],
  )

  const getSnapshot = useCallback(
    () => (enabled ? store.getSnapshot(keyParams) : EMPTY_UNAIDED_RESULTS_SNAPSHOT),
    [enabled, keyParams, store],
  )

  const snapshot = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => EMPTY_UNAIDED_RESULTS_SNAPSHOT,
  )

  const refresh = useCallback(async () => {
    if (!enabled) return
    await store.refresh({ ...keyParams, client: clientRef.current })
  }, [enabled, keyParams, store])

  const setPresentEarlierAudiogram = useCallback(
    (next: boolean) => {
      if (!enabled) return
      store.setPresentEarlierAudiogram(keyParams, next)
    },
    [enabled, keyParams, store],
  )

  return {
    ...snapshot,
    refresh,
    setPresentEarlierAudiogram,
  }
}
