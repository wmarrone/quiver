import type { OrgResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useOrg(slug: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['org', slug],
    enabled: slug != null && slug.length > 0,
    queryFn: (): Promise<OrgResponse> => client.orgs.get(slug!, { includeDeactivated: true }),
  })
}
