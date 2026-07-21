import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VendorContractListQuery } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

export function useVendorContractsList(query: VendorContractListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['vendor-contracts', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.vendorContracts.list(query, xOrgContext),
  })
}

export function useCreateVendorContractMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (body: Parameters<typeof client.vendorContracts.create>[0]) =>
      client.vendorContracts.create(body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vendor-contracts'] })
    },
  })
}

export function useUpdateVendorContractMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: ({
      slug,
      body,
    }: {
      slug: string
      body: Parameters<typeof client.vendorContracts.update>[1]
    }) => client.vendorContracts.update(slug, body, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vendor-contracts'] })
    },
  })
}

export function useDeactivateVendorContractMutation() {
  const client = useApiClient()
  const qc = useQueryClient()
  const { xOrgContext } = useOrgContext()
  return useMutation({
    mutationFn: (slug: string) => client.vendorContracts.remove(slug, xOrgContext),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['vendor-contracts'] })
    },
  })
}
