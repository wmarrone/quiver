import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
      await qc.invalidateQueries({ queryKey: ['session'] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
      await qc.invalidateQueries({ queryKey: ['myOrgs'] })
    },
  })
}
