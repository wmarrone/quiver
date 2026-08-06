import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrInvoicesListQuery, CdrLineItemsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

export function useCdrInvoices(query: CdrInvoicesListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdrInvoices', { ...query, xOrgContext: xOrgContext ?? null, orgSlug }],
    queryFn: () => client.cdr.listInvoices(query, xOrgContext),
  })
}

export function useCdrInvoice(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdrInvoice', slug, xOrgContext ?? null, orgSlug],
    queryFn: () => client.cdr.getInvoice(slug!, xOrgContext),
    enabled: slug != null && slug.length > 0,
  })
}

export function useCdrLineItems(query: CdrLineItemsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdrLineItems', { ...query, xOrgContext: xOrgContext ?? null, orgSlug }],
    queryFn: () => client.cdr.listLineItems(query, xOrgContext),
  })
}
