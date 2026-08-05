import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ArchimedesSimulateRequest } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'

const DEBOUNCE_MS = 300

export function useArchimedesSimulate(request: ArchimedesSimulateRequest | null) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const [debounced, setDebounced] = useState<ArchimedesSimulateRequest | null>(request)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(request), DEBOUNCE_MS)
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
