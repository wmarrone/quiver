import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'

export const ASSISTANT_GRANT_QUERY_KEY = ['me', 'assistant-grant'] as const

export function useAssistantGrantQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ASSISTANT_GRANT_QUERY_KEY,
    queryFn: () => client.assistantGrant.get(),
    retry: false,
  })
}
