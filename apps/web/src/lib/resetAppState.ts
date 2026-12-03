import type { CarePresenterClientEndReason } from '@quiver/types'
import type { QueryClient } from '@tanstack/react-query'
import { unaidedResultsStore } from '@/features/careWorkspace/unaidedResultsStore'
import { endPresenterSessionNow } from '@/features/presenter/presenterRuntime'

/**
 * Cancel in-flight queries and wipe the React Query cache.
 * Call on org switch and logout so PHI from a prior session/org cannot linger.
 *
 * An open patient-display session is ended first (AC-78): the wall must not keep showing a
 * patient after the session or org that opened it is gone. Callers that know the reason pass it;
 * the default covers any other wipe, which is an org or practice change.
 */
export async function resetAllQueries(
  qc: QueryClient,
  presenterEndReason: CarePresenterClientEndReason = 'org_switch',
): Promise<void> {
  await endPresenterSessionNow(presenterEndReason)
  unaidedResultsStore.clearAll()
  await qc.cancelQueries()
  qc.clear()
}
