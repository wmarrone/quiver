import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useSessionQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['session'],
    queryFn: () => client.auth.currentSession(),
    staleTime: 60_000,
  })
}
