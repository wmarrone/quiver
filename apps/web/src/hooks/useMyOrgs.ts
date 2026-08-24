import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clearClinicalPracticeOnSessionTeardown } from '@/hooks/clinicalPracticeContext'
import { resetAllQueries } from '@/lib/resetAppState'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useSessionQuery } from '@/hooks/useSession'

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
  const session = useSessionQuery()
  return useMutation({
    mutationFn: (orgSlug: string) => client.me.setActiveOrg({ orgSlug }),
    onSuccess: async () => {
      // Clinical last-practice is keyed by user+hat; wipe before remount so a
      // leftover slug from the previous hat cannot fire X-Org-Context.
      clearClinicalPracticeOnSessionTeardown(session.data?.principal?.slug)
      // Wipe cached PHI/tenant data, then hard-navigate so the shell remounts
      // against the new active org (HomeRedirect picks the shell default path).
      await resetAllQueries(qc)
      window.location.assign('/')
    },
  })
}
