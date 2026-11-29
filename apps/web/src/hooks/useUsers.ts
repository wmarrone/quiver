import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { UserListQuery } from '@quiver/api-client'
import type { CreateUserRequest } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useUsersList(query: UserListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['users', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.users.list(query, xOrgContext),
  })
}

export function useUserGet(slug: string | undefined, includeDeactivated?: boolean) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['user', slug, { includeDeactivated, xOrgContext: xOrgContext ?? null }],
    enabled: slug != null && slug.length > 0,
    queryFn: () => client.users.get(slug!, { includeDeactivated }, xOrgContext),
  })
}

export function useCreateUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({ body, orgSlug }: { body: CreateUserRequest; orgSlug?: string }) =>
      client.users.create(body, orgSlug ?? xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}

export function useUpdateUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.users.update>[1]
    }) => client.users.update(slug, body, xOrgContext),
    onSuccess: (_data, { slug }) => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      void qc.invalidateQueries({ queryKey: ['user', slug] })
    },
  })
}

export function useDeactivateUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.users.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}

export function useInviteDomainsQuery() {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['invite-domains', xOrgContext ?? null],
    queryFn: () => client.users.inviteDomains(xOrgContext),
  })
}

export function useUserLocationOptions(query?: { includeDeactivated?: boolean }, enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: [
      'user-location-options',
      { includeDeactivated: query?.includeDeactivated ?? false, xOrgContext: xOrgContext ?? null },
    ],
    enabled,
    queryFn: () => client.users.listLocationOptions(query, xOrgContext),
  })
}

export function useEnsureUserFromEhrUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: { ehrUserSlug: string }) =>
      client.users.ensureFromEhrUser(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      void qc.invalidateQueries({ queryKey: ['cdr-ehr-users'] })
    },
  })
}

export function useInviteUserFromEhrUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: { ehrUserSlug: string }) =>
      client.users.inviteFromEhrUser(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      void qc.invalidateQueries({ queryKey: ['cdr-ehr-users'] })
    },
  })
}
