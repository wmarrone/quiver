import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrEhrUsersListQuery } from '@quiver/api-client'
import type { PatchCdrEhrUserRequest } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useCdrEhrUsersList(query: CdrEhrUsersListQuery, enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdr-ehr-users', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.cdr.listEhrUsers(query, xOrgContext),
    enabled,
  })
}

export function usePatchCdrEhrUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: PatchCdrEhrUserRequest }) =>
      client.cdr.patchEhrUser(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cdr-ehr-users'] })
    },
  })
}
