import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useOrgProfile() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['org-profile', { xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.orgProfile.get(xOrgContext),
  })
}

export function useUpdateOrgProfileMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.orgProfile.update>[0]) =>
      client.orgProfile.update(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['org-profile'] })
    },
  })
}

export function useDeactivateOrgProfileMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: () => client.orgProfile.remove(xOrgContext),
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
