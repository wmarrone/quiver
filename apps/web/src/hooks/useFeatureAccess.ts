import { useApiClient } from '@/providers/ApiClientProvider'
import type { FeatureAccessResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

/**
 * Capability comes from the acting user's own org. One query — no shell/route split.
 */
export function useFeatureAccessQuery() {
  const client = useApiClient()

  return useQuery({
    queryKey: ['featureAccess'],
    queryFn: (): Promise<FeatureAccessResponse> => client.me.featureAccess(),
    staleTime: 60_000,
  })
}
