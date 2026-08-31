import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'

export function useCdrEhrListsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdr', 'ehr-lists', xOrgContext ?? null],
    queryFn: () => client.cdr.listEhrLists(xOrgContext),
  })
}
