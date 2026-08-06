import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { resetAllQueries } from '@/lib/resetAppState'
import { useApiClient } from '@/providers/ApiClientProvider'

export function useMyOrgsQuery(enabled = true) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['myOrgs'],
    queryFn: () => client.me.listOrgs(),
    enabled,
    staleTime: 60_000,
  })
}

export function useSetActiveOrgMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (orgSlug: string) => client.me.setActiveOrg({ orgSlug }),
    onSuccess: async () => {
      // Wipe cached PHI/tenant data, then hard-navigate so the shell remounts
      // against the new active org (HomeRedirect picks the shell default path).
      await resetAllQueries(qc)
      window.location.assign('/')
    },
  })
}
