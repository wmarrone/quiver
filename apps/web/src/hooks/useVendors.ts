import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { VendorListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

export function useVendorsList(query: VendorListQuery = {}) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['vendors', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.vendors.list(query, xOrgContext),
  })
}
