import type { QueryClient } from '@tanstack/react-query'

/**
 * Cancel in-flight queries and wipe the React Query cache.
 * Call on org switch and logout so PHI from a prior session/org cannot linger.
 */
export async function resetAllQueries(qc: QueryClient): Promise<void> {
  await qc.cancelQueries()
  qc.clear()
}
