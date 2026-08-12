import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { VCP_ACTUALS_HORIZONS, type VcpPlannerActualsQuery } from '@quiver/types'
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

function plannerActualsQueryKey(
  xOrgContext: string | undefined,
  query: VcpPlannerActualsQuery,
) {
  return [
    'vcp',
    'planner',
    'actuals',
    xOrgContext,
    query.horizon,
    query.locationId ?? null,
    query.operatingUnitSlug ?? null,
    query.tagSlug ?? null,
  ] as const
}

function scopeKey(query: VcpPlannerActualsQuery): string {
  return [
    query.horizon,
    query.locationId ?? '',
    query.operatingUnitSlug ?? '',
    query.tagSlug ?? '',
  ].join('|')
}

export function useVcpPlannerActualsQuery(
  query: VcpPlannerActualsQuery,
  opts?: { enabled?: boolean },
) {
  const client = useApiClient()
  const queryClient = useQueryClient()
  const { xOrgContext } = useOrgContext()
  const { horizon, locationId, operatingUnitSlug, tagSlug } = query
  const enabled = opts?.enabled !== false
  const currentScopeKey = scopeKey(query)

  useEffect(() => {
    if (!enabled) return
    for (const other of VCP_ACTUALS_HORIZONS) {
      if (other === horizon) continue
      const prefetchQuery: VcpPlannerActualsQuery = {
        horizon: other,
        locationId,
        operatingUnitSlug,
        tagSlug,
      }
      void queryClient.prefetchQuery({
        queryKey: plannerActualsQueryKey(xOrgContext, prefetchQuery),
        queryFn: async () => {
          const data = await client.vcp.getPlannerActuals(prefetchQuery, xOrgContext)
          toastLiveFallbackIfNeeded(data.source)
          return data
        },
        staleTime: 60_000,
      })
    }
  }, [client, enabled, horizon, locationId, operatingUnitSlug, tagSlug, queryClient, xOrgContext])

  return useQuery({
    queryKey: plannerActualsQueryKey(xOrgContext, query),
    queryFn: async () => {
      const data = await client.vcp.getPlannerActuals(
        { horizon, locationId, operatingUnitSlug, tagSlug },
        xOrgContext,
      )
      toastLiveFallbackIfNeeded(data.source)
      return data
    },
    enabled,
    staleTime: 60_000,
    placeholderData: (previousData, previousQuery) => {
      if (previousData == null || previousQuery == null) return undefined
      const prevKey = previousQuery.queryKey
      // Keep prior horizon while toggling only when scope dimensions match.
      const prevScope = [
        prevKey[4],
        prevKey[5] ?? '',
        prevKey[6] ?? '',
        prevKey[7] ?? '',
      ].join('|')
      return prevScope === currentScopeKey ? previousData : undefined
    },
  })
}
