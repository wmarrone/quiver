import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TpaFeeRoleKey } from '@quiver/types'

export function useCdrFeeMappingsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdr', 'fee-mappings', xOrgContext ?? null],
    queryFn: () => client.cdr.listFeeMappings(xOrgContext),
  })
}

export function usePutCdrFeeMappingMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      description,
      feeRole,
    }: {
      description: string
      feeRole: TpaFeeRoleKey | null
    }) => client.cdr.putFeeMapping({ description, feeRole }, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdr', 'fee-mappings'] })
    },
  })
}
