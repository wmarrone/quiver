import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { FeatureAccessResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export function useFeatureAccessQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['featureAccess', xOrgContext ?? null],
    queryFn: (): Promise<FeatureAccessResponse> => client.me.featureAccess(xOrgContext),
    staleTime: 60_000,
  })
}
