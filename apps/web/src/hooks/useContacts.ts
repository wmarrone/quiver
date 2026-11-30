import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { ContactListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useContactsList(query: ContactListQuery = {}, opts: { enabled?: boolean } = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['contacts', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.contacts.list(query, xOrgContext),
    enabled: opts.enabled ?? true,
  })
}

export function useCreateContactMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.contacts.create>[0]) =>
      client.contacts.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['contacts'] })
    },
  })
}

export function useUpdateContactMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.contacts.update>[1]
    }) => client.contacts.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['contacts'] })
    },
  })
}

export function useDeactivateContactMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.contacts.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['contacts'] })
    },
  })
}
