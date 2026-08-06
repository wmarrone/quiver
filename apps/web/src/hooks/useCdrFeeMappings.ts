import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TpaFeeRoleKey } from '@quiver/types'

export function useCdrFeeMappingsQuery() {
  const client = useApiClient()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdr', 'fee-mappings', orgSlug],
    queryFn: () => client.cdr.listFeeMappings(),
  })
}

export function usePutCdrFeeMappingMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      description,
      feeRole,
    }: {
      description: string
      feeRole: TpaFeeRoleKey | null
    }) => client.cdr.putFeeMapping({ description, feeRole }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdr', 'fee-mappings'] })
    },
  })
}
