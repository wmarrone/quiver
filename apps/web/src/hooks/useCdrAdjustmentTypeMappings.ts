import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { AdjustmentTypeRole } from '@quiver/types'

export function useCdrAdjustmentTypeMappingsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdr', 'adjustment-type-mappings', xOrgContext ?? null],
    queryFn: () => client.cdr.listAdjustmentTypeMappings(xOrgContext),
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
