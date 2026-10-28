import { useOrgContext } from '@/hooks/useOrgContext'
import { ARCHIMEDES_SIMULATE_DEBOUNCE_MS } from '@/lib/vcp/simulateDebounce'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ArchimedesPlannerSimulateRequest } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

/**
 * Debounced planner simulate. Pure CPU given `base` — no actuals re-derivation.
 * Deterministic for a given request, so staleTime is Infinity.
 */
export function useArchimedesPlannerSimulate(request: ArchimedesPlannerSimulateRequest | null) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const [debounced, setDebounced] = useState<ArchimedesPlannerSimulateRequest | null>(request)

  useEffect(() => {
    if (ARCHIMEDES_SIMULATE_DEBOUNCE_MS === 0) {
      setDebounced(request)
      return
    }
    const timer = window.setTimeout(() => setDebounced(request), ARCHIMEDES_SIMULATE_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [request])

  return useQuery({
    queryKey: ['archimedes', 'planner', 'simulate', debounced, xOrgContext],
    queryFn: () => client.archimedes.plannerSimulate(debounced!, xOrgContext),
    enabled: debounced != null,
    staleTime: Infinity,
    // Keep the prior result painted while the debounced key changes so the
    // compare matrix / fork buttons don't unmount during refetch.
    placeholderData: (previousData) => previousData,
  })
}
