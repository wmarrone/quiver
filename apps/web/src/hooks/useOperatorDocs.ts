import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useOperatorDocsList() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['operator-docs'],
    queryFn: () => client.operatorDocs.list(),
  })
}

export function useOperatorDoc(slug: string) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['operator-docs', slug],
    queryFn: () => client.operatorDocs.get(slug),
    enabled: slug.length > 0,
  })
}
