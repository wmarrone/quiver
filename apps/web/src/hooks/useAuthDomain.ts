import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainResponse, OrgResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'

export type AuthDomainListRow = AuthDomainResponse & { org: OrgResponse | null }

/**
 * Aggregated list of auth domains across all (or one) org. The auth-domain API
 * exposes a per-org list endpoint, so we fan out by org. Filtering by org slug
 * keeps the request count to one when scoped.
 */
export function useAuthDomainsList(opts: { orgSlug?: string | undefined } = {}) {
  const client = useApiClient()
  const orgSlug = opts.orgSlug
  return useQuery({
    queryKey: ['auth-domains', { orgSlug: orgSlug ?? null }],
    queryFn: async (): Promise<AuthDomainListRow[]> => {
      if (orgSlug != null && orgSlug.length > 0) {
        const [org, domains] = await Promise.all([
          client.orgs.get(orgSlug, { includeDeactivated: true }),
          client.authDomains.listByOrg(orgSlug),
        ])
        return domains.map((d) => ({ ...d, org }))
      }
      const orgs = await client.orgs.list({ includeDeactivated: true })
      const byId = new Map<number, OrgResponse>(orgs.map((o) => [o.id, o]))
      const lists = await Promise.all(
        orgs.map(async (o) => {
          try {
            return await client.authDomains.listByOrg(o.slug)
          } catch {
            return [] as AuthDomainResponse[]
          }
        }),
      )
      const flat: AuthDomainListRow[] = []
      for (const arr of lists) {
        for (const d of arr) {
          flat.push({ ...d, org: byId.get(d.orgId) ?? null })
        }
      }
      return flat
    },
  })
}

export function useAuthDomain(slug: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['auth-domain', slug],
    enabled: slug != null && slug.length > 0,
    queryFn: () => client.authDomains.get(slug!),
  })
}
