import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { RecomputeRptPatientCohortsRequest } from '@quiver/types'
import type { RptPatientCohortStatusQuery } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useRptPatientCohortRebuildRangeQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['rpt', 'patient-cohorts', 'rebuild-range', xOrgContext ?? null],
    queryFn: () => client.rpt.getPatientCohortRebuildRange(xOrgContext),
  })
}

export function useRptPatientCohortStatusQuery(
  query: RptPatientCohortStatusQuery,
  options?: { enabled?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled =
    (options?.enabled ?? true) && /^\d{4}-\d{2}$/.test(query.from) && /^\d{4}-\d{2}$/.test(query.to)
  return useQuery({
    queryKey: ['rpt', 'patient-cohorts', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.rpt.listPatientCohortStatus(query, xOrgContext),
    enabled,
  })
}

export function useRecomputeRptPatientCohortsMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: RecomputeRptPatientCohortsRequest = {}) =>
      client.rpt.recomputePatientCohorts(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['rpt', 'patient-cohorts'] })
      void qc.invalidateQueries({ queryKey: ['vcp', 'planner', 'actuals'] })
    },
  })
}
