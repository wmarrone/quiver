import { useOrgContext } from '@/hooks/useOrgContext'
import { toastLiveFallbackIfNeeded } from '@/hooks/vcpPlannerLiveFallbackToast'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VcpActualsHorizon } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

/** Cached hydration of org actuals into Archimedes base inputs (changes nightly). */
export function useArchimedesPlannerHydrate(
  horizon: VcpActualsHorizon,
  enabled = true,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()

  return useQuery({
    queryKey: ['archimedes', 'planner', 'hydrate', xOrgContext, horizon],
    queryFn: async () => {
      const data = await client.archimedes.plannerHydrate(horizon, xOrgContext)
      toastLiveFallbackIfNeeded(data.source)
      return data
    },
    enabled,
    staleTime: 60_000,
    placeholderData: (previousData) => previousData,
  })
}
