import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  CreateAuthDomainMembershipRequest,
  PatchAuthDomainMembershipRequest,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useAuthDomainMemberships(authDomainSlug: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['auth-domain-memberships', authDomainSlug],
    enabled: authDomainSlug != null && authDomainSlug.length > 0,
    queryFn: () => client.authDomains.listMemberships(authDomainSlug!),
  })
}

export function useCreateAuthDomainMembershipMutation(authDomainSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: CreateAuthDomainMembershipRequest) =>
      client.authDomains.createMembership(authDomainSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['auth-domain-memberships', authDomainSlug] })
    },
  })
}

export function usePatchAuthDomainMembershipMutation(authDomainSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ orgSlug, body }: { orgSlug: string; body: PatchAuthDomainMembershipRequest }) =>
      client.authDomains.patchMembership(authDomainSlug, orgSlug, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['auth-domain-memberships', authDomainSlug] })
    },
  })
}

export function useDeleteAuthDomainMembershipMutation(authDomainSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (orgSlug: string) => client.authDomains.deleteMembership(authDomainSlug, orgSlug),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['auth-domain-memberships', authDomainSlug] })
    },
  })
}
