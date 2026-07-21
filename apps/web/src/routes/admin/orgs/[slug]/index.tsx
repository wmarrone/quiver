import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { useOrg } from '@/hooks/useOrg'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'

export default function AdminOrgOverviewRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const client = useApiClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })

  if (orgQuery.isLoading || slug == null) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (orgQuery.isError || orgQuery.data == null) {
    return (
      <div className="w-full space-y-4 py-8">
        <p className="text-destructive text-sm" role="alert">
          Organization not found or you do not have access.
        </p>
        <Button type="button" variant="outline" asChild>
          <Link to="/admin/orgs">Back to organizations</Link>
        </Button>
      </div>
    )
  }

  const org = orgQuery.data
  const showBa = relQuery.data?.hasHipaaBa === true

  return (
    <>
      <OrgDetailSectionHeader orgSlug={org.slug} orgName={org.name} />
      <OrgOverviewPanel org={org} showHipaaBaBadge={showBa} orgDirectory={dirQuery.data ?? []} />
    </>
  )
}
