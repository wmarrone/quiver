import { displayLabel } from '@/lib/display'
import { useMyOrgsQuery } from '@/hooks/useMyOrgs'
import { useSessionQuery } from '@/hooks/useSession'

/** Display name for the session's active org, or an em dash if unknown. */
export function useActiveOrgName(): string {
  const { data: session } = useSessionQuery()
  const slug = session?.principal?.orgSlug
  const { data: myOrgs } = useMyOrgsQuery(slug != null && slug.length > 0)
  const fromList = myOrgs?.orgs?.find((o) => o.orgSlug === slug)?.orgName
  return displayLabel(fromList)
}
