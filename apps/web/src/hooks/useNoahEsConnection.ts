import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'

/** Operator status cache key. Cleared by `resetAllQueries` on org switch and logout. */
export function noahEsConnectionQueryKey(orgSlug: string): readonly ['noahEsConnection', string] {
  return ['noahEsConnection', orgSlug]
}

export function useNoahEsConnection(orgSlug: string) {
  const client = useApiClient()
  return useQuery({
    queryKey: noahEsConnectionQueryKey(orgSlug),
    queryFn: () => client.noahEs.getConnection(orgSlug),
    refetchInterval: (query) =>
      query.state.data?.latestHarvest?.status === 'running' ? 5_000 : false,
  })
}
