import { useQuery } from '@tanstack/react-query'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useSessionQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['session', xOrgContext ?? null],
    queryFn: () => client.auth.currentSession(xOrgContext),
    staleTime: 60_000,
  })
}
