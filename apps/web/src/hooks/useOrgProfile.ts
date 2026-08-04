import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useOrgProfile(ownerPracticeSlug?: string | null) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const slug = ownerPracticeSlug?.trim() || undefined
  return useQuery({
    queryKey: [
      'org-profile',
      { xOrgContext: xOrgContext ?? null, ownerPracticeSlug: slug ?? null },
    ],
    queryFn: () =>
      client.orgProfile.get(slug != null ? { ownerPracticeSlug: slug } : undefined, xOrgContext),
    enabled: ownerPracticeSlug !== null,
  })
}

export function useUpdateOrgProfileMutation(ownerPracticeSlug?: string | null) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  const slug = ownerPracticeSlug?.trim() || undefined
  return useMutation({
    mutationFn: (body: Parameters<typeof client.orgProfile.update>[0]) =>
      client.orgProfile.update(
        {
          ...body,
          ...(slug != null ? { ownerPracticeSlug: slug } : {}),
        },
        xOrgContext,
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['org-profile'] })
    },
  })
}

export function useDeactivateOrgProfileMutation(ownerPracticeSlug?: string | null) {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  const slug = ownerPracticeSlug?.trim() || undefined
  return useMutation({
    mutationFn: () =>
      client.orgProfile.remove(slug != null ? { ownerPracticeSlug: slug } : undefined, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['org-profile'] })
    },
  })
}

export function useContactsList() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['contacts', { xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.contacts.list({}, xOrgContext),
  })
}
