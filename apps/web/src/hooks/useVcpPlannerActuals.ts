import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VcpActualsHorizon } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export function useVcpPlannerActualsQuery(horizon: VcpActualsHorizon) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()

  return useQuery({
    queryKey: ['vcp', 'planner', 'actuals', xOrgContext, horizon],
    queryFn: () => client.vcp.getPlannerActuals({ horizon }, xOrgContext),
    staleTime: 60_000,
  })
}
