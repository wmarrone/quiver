import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { LocationListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useLocationsList(query: LocationListQuery, enabled = true) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['locations', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.locations.list(query, xOrgContext),
    enabled,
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

export function useOrgLocationEhrLinks(orgSlug: string | undefined, enabled = true) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['orgLocationEhrLinks', orgSlug],
    queryFn: () => client.orgLocations.listEhrLinks(orgSlug!),
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
  })
}

export function useAttachLocationEhrLinkMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { locationSlug: string; ehrId: string }) =>
      client.orgLocations.attachEhrLink(orgSlug, input.locationSlug, { ehrId: input.ehrId }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgLocationEhrLinks', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['locations'] })
    },
  })
}

export function useSetLocationCdrPrimaryMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { locationSlug: string; linkSlug: string }) =>
      client.orgLocations.setCdrPrimary(orgSlug, input.locationSlug, input.linkSlug),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgLocationEhrLinks', orgSlug] })
    },
  })
}

export function useMergeLocationsMutation(orgSlug: string) {
  const client = useApiClient()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { sourceSlug: string; survivorSlug: string }) =>
      client.orgLocations.merge(orgSlug, input.sourceSlug, { survivorSlug: input.survivorSlug }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['orgLocationEhrLinks', orgSlug] })
      void qc.invalidateQueries({ queryKey: ['locations'] })
    },
  })
}

export function useLocationMergeRun(orgSlug: string | undefined, runSlug: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['locationMergeRun', orgSlug, runSlug],
    queryFn: () => client.orgLocations.getMerge(orgSlug!, runSlug!),
    enabled: orgSlug != null && orgSlug.length > 0 && runSlug != null && runSlug.length > 0,
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return status === 'running' ? 2000 : false
    },
  })
}
