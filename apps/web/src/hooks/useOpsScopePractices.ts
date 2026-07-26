import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useOrgContext } from '@/hooks/useOrgContext'

export function useOpsScopePracticesQuery(enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['opsScopePractices', xOrgContext ?? null],
    queryFn: () => client.opsScope.listPractices(xOrgContext),
    enabled,
    staleTime: 60_000,
  })
}
