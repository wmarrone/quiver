import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VendorListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useVendorsList(query: VendorListQuery = {}, opts: { enabled?: boolean } = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['vendors', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.vendors.list(query, xOrgContext),
    enabled: opts.enabled ?? true,
  })
}

export function useCreateVendorMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.vendors.create>[0]) =>
      client.vendors.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vendors'] })
    },
  })
}

export function useUpdateVendorMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.vendors.update>[1]
    }) => client.vendors.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vendors'] })
    },
  })
}

export function useDeactivateVendorMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.vendors.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vendors'] })
    },
  })
}
