import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrPaymentsListQuery } from '@quiver/api-client'
import { useQuery } from '@tanstack/react-query'

export function useCdrPayments(query: CdrPaymentsListQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdrPayments', { ...query, xOrgContext: xOrgContext ?? null }],
    queryFn: () => client.cdr.listPayments(query, xOrgContext),
  })
}

export function useCdrPayment(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  return useQuery({
    queryKey: ['cdrPayment', slug, xOrgContext ?? null],
    queryFn: () => client.cdr.getPayment(slug!, xOrgContext),
    enabled: slug != null && slug.length > 0,
  })
}
