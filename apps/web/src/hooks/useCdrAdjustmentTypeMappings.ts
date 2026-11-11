import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AdjustmentTypeRole, CdrAdjustmentTypeMappingListResponse } from '@quiver/types'

export function useCdrAdjustmentTypeMappingsQuery() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  const queryKey = ['cdr', 'adjustment-type-mappings', xOrgContext ?? null] as const
  return useQuery({
    queryKey,
    queryFn: async () => {
      const cached = qc.getQueryData<CdrAdjustmentTypeMappingListResponse>(queryKey)
      const recalculating = cached != null && cached.currentRevision !== cached.recomputedRevision
      const listed = await client.cdr.listAdjustmentTypeMappings(xOrgContext, {
        includeExamples: !recalculating,
      })
      if (recalculating && listed.currentRevision === listed.recomputedRevision) {
        return client.cdr.listAdjustmentTypeMappings(xOrgContext, { includeExamples: true })
      }
      return listed
    },
    refetchInterval: (query) => {
      const data = query.state.data
      if (data == null || data.currentRevision === data.recomputedRevision) return false
      return 5000
    },
  })
}

export function usePutCdrAdjustmentTypeMappingMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: { adjustmentType: string; role: AdjustmentTypeRole }) =>
      client.cdr.putAdjustmentTypeMapping(body, xOrgContext),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['cdr', 'adjustment-type-mappings'] })
      await qc.invalidateQueries({ queryKey: ['kpi-history'] })
      await qc.invalidateQueries({ queryKey: ['vcp', 'planner', 'actuals'] })
    },
  })
}

export function useDeleteCdrAdjustmentTypeMappingMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.cdr.deleteAdjustmentTypeMapping(slug, xOrgContext),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['cdr', 'adjustment-type-mappings'] })
      await qc.invalidateQueries({ queryKey: ['kpi-history'] })
      await qc.invalidateQueries({ queryKey: ['vcp', 'planner', 'actuals'] })
    },
  })
}
