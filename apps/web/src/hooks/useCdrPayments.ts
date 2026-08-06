import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrPaymentsListQuery } from '@quiver/api-client'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

type CdrPaymentsInfiniteQuery = Omit<CdrPaymentsListQuery, 'cursor'>

/** Forward-only cursor list via `nextCursor` (no total / offset). */
export function useCdrPayments(query: CdrPaymentsInfiniteQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useInfiniteQuery({
    queryKey: ['cdrPayments', { ...query, xOrgContext: xOrgContext ?? null, orgSlug }],
    queryFn: ({ pageParam }) =>
      client.cdr.listPayments(
        { ...query, ...(pageParam != null ? { cursor: pageParam } : {}) },
        xOrgContext,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}

export function useCdrPayment(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  return useQuery({
    queryKey: ['cdrPayment', slug, xOrgContext ?? null, orgSlug],
    queryFn: () => client.cdr.getPayment(slug!, xOrgContext),
    enabled: slug != null && slug.length > 0,
  })
}
