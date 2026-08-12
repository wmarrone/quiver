import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { LocationTagListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useLocationTagsList(query: LocationTagListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['locationTags', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.locationTags.list(query, xOrgContext),
  })
}

export function useLocationTagGet(slug: string | undefined, includeDeactivated = false) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled = slug != null && slug.length > 0
  return useQuery({
    queryKey: [
      'locationTags',
      'get',
      { slug: slug ?? null, includeDeactivated, xOrgContext: xOrgContext ?? null },
    ],
    queryFn: () => client.locationTags.get(slug!, { includeDeactivated }, xOrgContext),
    enabled,
  })
}

export function useCreateLocationTagMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.locationTags.create>[0]) =>
      client.locationTags.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locationTags'] })
    },
  })
}

export function useUpdateLocationTagMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.locationTags.update>[1]
    }) => client.locationTags.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locationTags'] })
    },
  })
}

export function useDeactivateLocationTagMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.locationTags.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locationTags'] })
    },
  })
}
