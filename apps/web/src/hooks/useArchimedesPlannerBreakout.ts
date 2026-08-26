import { useOrgContext } from '@/hooks/useOrgContext'
import { toastLiveFallbackIfNeeded } from '@/hooks/vcpPlannerLiveFallbackToast'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VcpActualsHorizon } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

/** Cached hierarchy breakout (changes nightly with actuals). */
export function useArchimedesPlannerBreakout(
  horizon: VcpActualsHorizon,
  enabled = true,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()

  return useQuery({
    queryKey: ['archimedes', 'planner', 'breakout', xOrgContext, horizon],
    queryFn: async () => {
      const data = await client.archimedes.plannerBreakout(horizon, xOrgContext)
      toastLiveFallbackIfNeeded(data.source)
      return data
    },
    enabled,
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
  })
}
