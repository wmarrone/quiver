import { useActiveOrgSlug } from '@/hooks/useActiveOrgSlug'
import {
  useClinicalPhiQueryEnabled,
  useClinicalPracticeKey,
} from '@/hooks/useClinicalPhiQueryEnabled'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CdrInvoicesListQuery, CdrLineItemsListQuery } from '@quiver/api-client'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

type CdrInvoicesInfiniteQuery = Omit<CdrInvoicesListQuery, 'cursor'>
type CdrLineItemsInfiniteQuery = Omit<CdrLineItemsListQuery, 'cursor'>

/** Forward-only cursor list via `nextCursor` (no total / offset). */
export function useCdrInvoices(query: CdrInvoicesInfiniteQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useInfiniteQuery({
    queryKey: ['cdrInvoices', { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey }],
    queryFn: ({ pageParam }) =>
      client.cdr.listInvoices(
        { ...query, ...(pageParam != null ? { cursor: pageParam } : {}) },
        xOrgContext,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: phiEnabled,
  })
}

export function useCdrInvoice(slug: string | undefined) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useQuery({
    queryKey: ['cdrInvoice', slug, xOrgContext ?? null, orgSlug, practiceKey],
    queryFn: () => client.cdr.getInvoice(slug!, xOrgContext),
    enabled: phiEnabled && slug != null && slug.length > 0,
  })
}

/** Forward-only cursor list via `nextCursor` (no total / offset). */
export function useCdrLineItems(query: CdrLineItemsInfiniteQuery) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = useActiveOrgSlug()
  const phiEnabled = useClinicalPhiQueryEnabled()
  const practiceKey = useClinicalPracticeKey()
  return useInfiniteQuery({
    queryKey: ['cdrLineItems', { ...query, xOrgContext: xOrgContext ?? null, orgSlug, practice: practiceKey }],
    queryFn: ({ pageParam }) =>
      client.cdr.listLineItems(
        { ...query, ...(pageParam != null ? { cursor: pageParam } : {}) },
        xOrgContext,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: phiEnabled,
  })
}
