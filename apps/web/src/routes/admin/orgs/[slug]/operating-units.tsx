import { OperationalOperatingUnitsList } from '@/components/operational/OperationalOperatingUnitsList'
import { useOrg } from '@/hooks/useOrg'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useParams } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'

export default function AdminOrgOperatingUnitsRoute() {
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
        orgName={org?.name?.trim() || '—'}
        section="Operating units"
      />
      <p className="text-muted-foreground text-sm">
        {org?.isPracticeGroup
          ? 'Group units on this practice group compose leaf units across member EHR practices.'
          : 'Non-overlapping partitions of this practice’s locations for IWMS and VCP Planner.'}
      </p>
      <OperationalOperatingUnitsList
        ownerPracticeSlug={slug}
        isPracticeGroup={org?.isPracticeGroup === true}
        unitHref={(unitSlug) =>
          `/admin/orgs/${encodeURIComponent(slug)}/operating-units/${encodeURIComponent(unitSlug)}`
        }
      />
    </div>
  )
}
