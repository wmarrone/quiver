import { OperationalLocationTagsList } from '@/components/operational/OperationalLocationTagsList'
import { useOrg } from '@/hooks/useOrg'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useParams } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'

export default function AdminOrgLocationTagsRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const orgQuery = useOrg(slug.length > 0 ? slug : undefined)

  if (orgQuery.isLoading || slug.length === 0) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  const org = orgQuery.data

  return (
    <div className="flex w-full min-w-0 flex-col gap-6">
      <OrgDetailSectionHeader
        orgSlug={slug}
        orgName={formatOrgNameWithEhrBinding(org)}
        section="Location tags"
      />
      <p className="text-muted-foreground text-sm">
        Overlapping labels for filtering this practice’s locations. Tags are not reconciling
        rollups.
      </p>
      <OperationalLocationTagsList
        ownerPracticeSlug={slug}
        tagHref={(tagSlug) =>
          `/admin/orgs/${encodeURIComponent(slug)}/location-tags/${encodeURIComponent(tagSlug)}`
        }
      />
    </div>
  )
}
