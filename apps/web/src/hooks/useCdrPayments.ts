import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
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
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useInfiniteQuery({
    queryKey: ['cdrPayments', { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey }],
    queryFn: ({ pageParam }) =>
      client.cdr.listPayments(
        { ...query, ...(pageParam != null ? { cursor: pageParam } : {}) },
        xOrgContext,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: phiEnabled,
  })
}

export function useCdrPayment(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['cdrPayment', slug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getPayment(slug!, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
  })
}
