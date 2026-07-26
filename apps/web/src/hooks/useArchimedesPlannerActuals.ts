import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VcpActualsHorizon } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

/** Fetch org planner actuals (including monthly series) for Archimedes Planner trend dialogs. */
export function useArchimedesPlannerActuals(horizon: VcpActualsHorizon) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()

  return useQuery({
    queryKey: ['archimedes', 'planner', 'actuals', xOrgContext, horizon],
    queryFn: () => client.vcp.getPlannerActuals({ horizon }, xOrgContext),
    staleTime: 60_000,
  })
}
