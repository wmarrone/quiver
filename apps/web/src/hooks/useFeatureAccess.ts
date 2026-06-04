import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { FeatureAccessResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export type FeatureAccessQueryScope = 'route' | 'shell'

/**
 * - `route` (default): honors `X-Org-Context` from `/admin/orgs/:slug/...` for guards and page logic.
 * - `shell`: session home / impersonation effective org only — used for sidebar nav so operator Tools
 *   stay visible on platform admin org-detail routes.
 */
export function useFeatureAccessQuery(options?: { scope?: FeatureAccessQueryScope }) {
  const scope = options?.scope ?? 'route'
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const orgContext = scope === 'route' ? (xOrgContext ?? null) : null

  return useQuery({
    queryKey: ['featureAccess', scope, orgContext],
    queryFn: (): Promise<FeatureAccessResponse> => client.me.featureAccess(orgContext ?? undefined),
    staleTime: 60_000,
  })
}
