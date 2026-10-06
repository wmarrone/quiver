import type { NoahEsActivityWindow } from '@quiver/types'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'

/** Cleared by `resetAllQueries` on org switch and logout. */
export function noahEsEventActivityQueryKey(
  orgSlug: string,
  window: NoahEsActivityWindow,
): readonly ['noahEsEventActivity', string, NoahEsActivityWindow] {
  return ['noahEsEventActivity', orgSlug, window]
}

export function useNoahEsEventActivity(orgSlug: string, window: NoahEsActivityWindow) {
  const client = useApiClient()
  return useInfiniteQuery({
    queryKey: noahEsEventActivityQueryKey(orgSlug, window),
    queryFn: ({ pageParam }) =>
      client.noahEs.getEventActivity(orgSlug, {
        window,
        cursor: pageParam,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  })
}
