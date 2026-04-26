import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { UserListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useUsersList(query: UserListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['users', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.users.list(query, xOrgContext),
  })
}

export function useUserGet(id: number | undefined, includeDeactivated?: boolean) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['user', id, { includeDeactivated, xOrgContext: xOrgContext ?? null }],
    enabled: id != null && id > 0,
    queryFn: () => client.users.get(id!, { includeDeactivated }, xOrgContext),
  })
}

export function useCreateUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.users.create>[0]) =>
      client.users.create(body, xOrgContext),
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
    mutationFn: ({ id, body }: { id: number; body: Parameters<typeof client.users.update>[1] }) =>
      client.users.update(id, body, xOrgContext),
    onSuccess: (_data, { id }) => {
      void qc.invalidateQueries({ queryKey: ['users'] })
      void qc.invalidateQueries({ queryKey: ['user', id] })
    },
  })
}

export function useDeactivateUserMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (id: number) => client.users.remove(id, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['users'] })
    },
  })
}
