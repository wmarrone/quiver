import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { FeatureKey } from '@quiver/types'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

export function useUserAccess(
  userSlug: string | undefined,
  opts?: { orgSlug?: string; enabled?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = opts?.orgSlug
  const enabled = (opts?.enabled ?? true) && userSlug != null && userSlug.length > 0

  return useQuery({
    queryKey: [
      'user-access',
      userSlug,
      { orgSlug: orgSlug ?? null, xOrgContext: xOrgContext ?? null },
    ],
    enabled,
    queryFn: () =>
      client.users.getAccess(userSlug!, orgSlug != null ? { orgSlug } : undefined, xOrgContext),
  })
}

export function useUserAccessHistory(
  userSlug: string | undefined,
  opts?: { orgSlug?: string; limit?: number; enabled?: boolean },
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgSlug = opts?.orgSlug
  const limit = opts?.limit ?? 25
  const enabled = (opts?.enabled ?? true) && userSlug != null && userSlug.length > 0

  return useInfiniteQuery({
    queryKey: [
      'user-access-history',
      userSlug,
      { orgSlug: orgSlug ?? null, limit, xOrgContext: xOrgContext ?? null },
    ],
    enabled,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      client.users.getAccessHistory(
        userSlug!,
        {
          ...(orgSlug != null ? { orgSlug } : {}),
          ...(pageParam != null ? { cursor: pageParam } : {}),
          limit,
        },
        xOrgContext,
      ),
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  })
}

export function useOrgFeatureHolders(
  orgSlug: string | undefined,
  query?: { featureKey?: FeatureKey; practiceSlug?: string },
  enabled = true,
) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const featureKey = query?.featureKey
  const practiceSlug = query?.practiceSlug

  return useQuery({
    queryKey: [
      'org-feature-holders',
      orgSlug,
      {
        featureKey: featureKey ?? null,
        practiceSlug: practiceSlug ?? null,
        xOrgContext: xOrgContext ?? null,
      },
    ],
    enabled: enabled && orgSlug != null && orgSlug.length > 0,
    queryFn: () =>
      client.orgs.getFeatureHolders(
        orgSlug!,
        {
          ...(featureKey != null ? { featureKey } : {}),
          ...(practiceSlug != null ? { practiceSlug } : {}),
        },
        xOrgContext,
      ),
  })
}
