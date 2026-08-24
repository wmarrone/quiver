import { useQuery } from '@tanstack/react-query'
import { useAdminOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'

/**
 * Session for shell / nav. Uses operator admin org context only — never the
 * customer clinical practice gate (that would rewrite the Network hat principal).
 */
export function useSessionQuery() {
  const client = useApiClient()
  const { xOrgContext } = useAdminOrgContext()
  return useQuery({
    queryKey: ['session', xOrgContext ?? null],
    queryFn: () => client.auth.currentSession(xOrgContext),
    staleTime: 60_000,
  })
}
