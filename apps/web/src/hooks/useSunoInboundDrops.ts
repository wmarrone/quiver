import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PutSageExportAllowlistRequest } from '@quiver/types'

export function useSunoInboundDropsQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['cdr', 'inbound-drops'],
    queryFn: () => client.cdr.listInboundDrops(),
  })
}

export function useSunoInboundInboxQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['cdr', 'inbound-inbox'],
    queryFn: () => client.cdr.listInboundInbox(),
  })
}

export function useSageExportAllowlistQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['cdr', 'sage-export-allowlist'],
    queryFn: () => client.cdr.listSageExportAllowlist(),
  })
}

export function useSageExportPublishesQuery() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['cdr', 'sage-export-publishes'],
    queryFn: () => client.cdr.listSageExportPublishes(),
  })
}

export function useReplaceSageExportAllowlistMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: PutSageExportAllowlistRequest) => client.cdr.putSageExportAllowlist(body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['cdr', 'sage-export-allowlist'] })
    },
  })
}
