import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useDefinitions() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['definitions'],
    queryFn: () => client.definitions.list(),
    staleTime: 5 * 60_000,
  })
}
