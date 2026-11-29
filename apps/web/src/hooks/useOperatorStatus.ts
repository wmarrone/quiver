import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { MappingImpactKind, SecurityEventsWindow } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export const OPERATOR_STATUS_QUERY_KEY = ['operator', 'status'] as const

export function usePlatformStatusQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: OPERATOR_STATUS_QUERY_KEY,
    queryFn: () => client.operator.getStatus(),
  })
}

export function useSecurityEventsSummaryQuery(window: SecurityEventsWindow) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['operator', 'security-events', 'summary', window],
    queryFn: () => client.operator.getSecurityEventsSummary({ window }),
  })
}

export function useMappingImpactQuery(kind: MappingImpactKind, enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdr', 'mapping-impact', kind, xOrgContext ?? null],
    queryFn: () => client.cdr.getMappingImpact(kind, xOrgContext),
    enabled,
    staleTime: 5 * 60 * 1000,
  })
}
