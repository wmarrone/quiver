import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OperatingUnitListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useOperatingUnitsList(query: OperatingUnitListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['operatingUnits', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.operatingUnits.list(query, xOrgContext),
  })
}

export function useOperatingUnitGet(slug: string | undefined, includeDeactivated = false) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const enabled = slug != null && slug.length > 0
  return useQuery({
    queryKey: [
      'operatingUnits',
      'get',
      { slug: slug ?? null, includeDeactivated, xOrgContext: xOrgContext ?? null },
    ],
    queryFn: () => client.operatingUnits.get(slug!, { includeDeactivated }, xOrgContext),
    enabled,
  })
}

export function useCreateOperatingUnitMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.operatingUnits.create>[0]) =>
      client.operatingUnits.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operatingUnits'] })
    },
  })
}

export function useUpdateOperatingUnitMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.operatingUnits.update>[1]
    }) => client.operatingUnits.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operatingUnits'] })
    },
  })
}

export function useReplaceOperatingUnitMembersMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.operatingUnits.replaceMembers>[1]
    }) => client.operatingUnits.replaceMembers(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operatingUnits'] })
      void qc.invalidateQueries({ queryKey: ['locations'] })
    },
  })
}

export function useDeactivateOperatingUnitMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.operatingUnits.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operatingUnits'] })
    },
  })
}
