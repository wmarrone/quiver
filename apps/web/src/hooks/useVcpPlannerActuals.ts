import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { VCP_ACTUALS_HORIZONS, type VcpActualsHorizon } from '@quiver/types'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

export function useVcpPlannerActualsQuery(horizon: VcpActualsHorizon) {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const { xOrgContext } = useOrgContext()

  useEffect(() => {
    for (const other of VCP_ACTUALS_HORIZONS) {
      if (other === horizon) continue
      void queryClient.prefetchQuery({
        queryKey: ['vcp', 'planner', 'actuals', xOrgContext, other],
        queryFn: () => client.vcp.getPlannerActuals({ horizon: other }, xOrgContext),
        staleTime: 60_000,
      })
    }
  }, [client, horizon, queryClient, xOrgContext])

  return useQuery({
    queryKey: ['vcp', 'planner', 'actuals', xOrgContext, horizon],
    queryFn: () => client.vcp.getPlannerActuals({ horizon }, xOrgContext),
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
  })
}
