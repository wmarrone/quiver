import { useMyOrgsQuery } from '@/hooks/useMyOrgs'
import { useSessionQuery } from '@/hooks/useSession'
import { formatOrgNameWithEhrBinding } from '@quiver/types'

/** Display name for the session's active org, or an em dash if unknown. */
export function useActiveOrgName(): string {
  const { data: session } = useSessionQuery()
  const slug = session?.principal?.orgSlug
  const { data: myOrgs } = useMyOrgsQuery(slug != null && slug.length > 0)
  const fromList = myOrgs?.orgs?.find((o) => o.orgSlug === slug)
  return formatOrgNameWithEhrBinding(
    fromList != null
      ? { name: fromList.orgName, ehrSystem: fromList.ehrSystem, ehrPracticeId: fromList.ehrPracticeId }
      : null,
  )
}
