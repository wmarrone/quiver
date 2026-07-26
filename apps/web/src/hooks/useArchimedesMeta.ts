import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'

export function useArchimedesMetaQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['archimedes', 'meta', xOrgContext],
    queryFn: () => client.archimedes.getMeta(xOrgContext),
  })
}
