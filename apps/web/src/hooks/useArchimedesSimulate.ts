import { useOrgContext } from '@/hooks/useOrgContext'
import { ARCHIMEDES_SIMULATE_DEBOUNCE_MS } from '@/lib/vcp/simulateDebounce'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ArchimedesSimulateRequest } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

export function useArchimedesSimulate(request: ArchimedesSimulateRequest | null) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const [debounced, setDebounced] = useState<ArchimedesSimulateRequest | null>(request)

  useEffect(() => {
    if (ARCHIMEDES_SIMULATE_DEBOUNCE_MS === 0) {
      setDebounced(request)
      return
    }
    const timer = window.setTimeout(() => setDebounced(request), ARCHIMEDES_SIMULATE_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [request])

  return useQuery({
    queryKey: ['archimedes', 'simulate', debounced, xOrgContext],
    queryFn: () => client.archimedes.simulate(debounced!, xOrgContext),
    enabled: debounced != null,
    // Deterministic for a given request (name/color are not in the payload).
    staleTime: Infinity,
    // Keep the prior result painted while the debounced key changes so the
    // compare matrix / fork buttons don't unmount during refetch.
    placeholderData: (previousData) => previousData,
  })
}
