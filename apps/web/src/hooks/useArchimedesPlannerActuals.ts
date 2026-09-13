import { useOrgContext } from '@/hooks/useOrgContext'
import { toastLiveFallbackIfNeeded } from '@/hooks/vcpPlannerLiveFallbackToast'
import { useApiClient } from '@/providers/ApiClientProvider'
import { VCP_ACTUALS_HORIZONS, type VcpActualsHorizon } from '@quiver/types'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

/** Fetch org planner actuals (including monthly series) for Archimedes Planner. */
export function useArchimedesPlannerActuals(horizon: VcpActualsHorizon, enabled = true) {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const { xOrgContext } = useOrgContext()

  useEffect(() => {
    if (!enabled) return
    for (const other of VCP_ACTUALS_HORIZONS) {
      if (other === horizon) continue
      void queryClient.prefetchQuery({
        queryKey: ['archimedes', 'planner', 'actuals', xOrgContext, other],
        queryFn: async () => {
          const data = await client.vcp.getPlannerActuals({ horizon: other }, xOrgContext)
          toastLiveFallbackIfNeeded(data.source)
          return data
        },
        staleTime: 60_000,
      })
    }
  }, [client, enabled, horizon, queryClient, xOrgContext])

  return useQuery({
    queryKey: ['archimedes', 'planner', 'actuals', xOrgContext, horizon],
    queryFn: async () => {
      const data = await client.vcp.getPlannerActuals({ horizon }, xOrgContext)
      toastLiveFallbackIfNeeded(data.source)
      return data
    },
    enabled,
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
  })
}
