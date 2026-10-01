import { useOrgContext } from '@/hooks/useOrgContext'
import { toastLiveFallbackIfNeeded } from '@/hooks/vcpPlannerLiveFallbackToast'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VcpPlannerActualsQuery } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

/** Location or operating-unit slice. Omit both for the practice rollup. `locationId` 0 is Unattributed. */
export type ArchimedesPlannerActualsScope = Pick<
  VcpPlannerActualsQuery,
  'locationId' | 'operatingUnitSlug'
>

/**
 * T12 planner actuals, including the monthly series for trend charts.
 * Does not prefetch T3. A missing location id is the practice rollup; `0` is sent.
 */
export function useArchimedesPlannerActuals(enabled = true, scope?: ArchimedesPlannerActualsScope) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const locationId = scope?.locationId
  const operatingUnitSlug = scope?.operatingUnitSlug

  return useQuery({
    queryKey: [
      'archimedes',
      'planner',
      'actuals',
      xOrgContext ?? null,
      'T12',
      locationId ?? null,
      operatingUnitSlug ?? null,
    ],
    queryFn: async () => {
      const data = await client.vcp.getPlannerActuals(
        {
          horizon: 'T12',
          ...(locationId != null ? { locationId } : {}),
          ...(operatingUnitSlug != null && operatingUnitSlug.length > 0
            ? { operatingUnitSlug }
            : {}),
        },
        xOrgContext,
      )
      toastLiveFallbackIfNeeded(data.source)
      return data
    },
    enabled,
    staleTime: 60_000,
  })
}
