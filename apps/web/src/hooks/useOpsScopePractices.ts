import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'

/**
 * @param enabled — when false, skip the request
 * @param ignoreOrgContext — when true, always resolve from the session hat (no X-Org-Context).
 *   Required for the clinical practice gate: sending the selected practice would collapse
 *   ops-scope to that practice alone.
 */
export function useOpsScopePracticesQuery(enabled = true, ignoreOrgContext = false) {
  const client = useApiClient()
  // Conditionally call would break rules of hooks — always call, ignore when requested.
  const { xOrgContext } = useOrgContext()
  const ctx = ignoreOrgContext ? undefined : xOrgContext
  return useQuery({
    queryKey: ['opsScopePractices', ctx ?? null, ignoreOrgContext ? 'hat' : 'ctx'],
    queryFn: () => client.opsScope.listPractices(ctx),
    enabled,
    staleTime: 60_000,
  })
}
