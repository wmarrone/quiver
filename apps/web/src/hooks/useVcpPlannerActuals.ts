import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { VCP_ACTUALS_HORIZONS, type VcpActualsHorizon } from '@quiver/types'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { toast } from 'sonner'

export const VCP_PLANNER_LIVE_FALLBACK_TOAST_ID = 'vcp-planner-live-fallback'

const LIVE_FALLBACK_MESSAGE =
  'Planner is using a slower live calculation because precomputed data is missing or outdated.'

/** Notify once per org context when any horizon falls back to live CDR. */
export function toastLiveFallbackIfNeeded(source: 'snapshot' | 'live' | undefined): void {
  if (source !== 'live') return
  toast.warning(LIVE_FALLBACK_MESSAGE, { id: VCP_PLANNER_LIVE_FALLBACK_TOAST_ID })
}

export function useVcpPlannerActualsQuery(horizon: VcpActualsHorizon) {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const { xOrgContext } = useOrgContext()

  useEffect(() => {
    for (const other of VCP_ACTUALS_HORIZONS) {
      if (other === horizon) continue
      void queryClient.prefetchQuery({
        queryKey: ['vcp', 'planner', 'actuals', xOrgContext, other],
        queryFn: async () => {
          const data = await client.vcp.getPlannerActuals({ horizon: other }, xOrgContext)
          toastLiveFallbackIfNeeded(data.source)
          return data
        },
        staleTime: 60_000,
      })
    }
  }, [client, horizon, queryClient, xOrgContext])

  const query = useQuery({
    queryKey: ['vcp', 'planner', 'actuals', xOrgContext, horizon],
    queryFn: async () => {
      const data = await client.vcp.getPlannerActuals({ horizon }, xOrgContext)
      toastLiveFallbackIfNeeded(data.source)
      return data
    },
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
  })

  return query
}
