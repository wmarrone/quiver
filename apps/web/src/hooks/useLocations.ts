import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { LocationListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useLocationsList(query: LocationListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['locations', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.locations.list(query, xOrgContext),
  })
}

export function useLocationGet(slug: string | undefined, includeDeactivated = false) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled = slug != null && slug.length > 0
  return useQuery({
    queryKey: [
      'locations',
      'get',
      { slug: slug ?? null, includeDeactivated, xOrgContext: xOrgContext ?? null },
    ],
    queryFn: () => client.locations.get(slug!, { includeDeactivated }, xOrgContext),
    enabled,
  })
}

export function useCreateLocationMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.locations.create>[0]) =>
      client.locations.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locations'] })
    },
  })
}

export function useUpdateLocationMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.locations.update>[1]
    }) => client.locations.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locations'] })
    },
  })
}

export function useDeactivateLocationMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.locations.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['locations'] })
    },
  })
}
