import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'

export function useSunoInboundDropsQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['cdr', 'inbound-drops'],
    queryFn: () => client.cdr.listInboundDrops(),
  })
}
