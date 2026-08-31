import { LocationList } from '@/components/locations/LocationList'
import { useOrg } from '@/hooks/useOrg'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { Link, useParams } from 'react-router-dom'
import { formatOrgNameWithEhrBinding } from '@quiver/types'

export default function PlatformOrgLocationsRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const orgQuery = useOrg(slug.length > 0 ? slug : undefined)
  const orgDetailPath = `/admin/orgs/${encodeURIComponent(slug)}`
  const orgCrumbLabel = formatOrgNameWithEhrBinding(orgQuery.data)

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <Breadcrumb className="w-full min-w-0">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to="/admin/orgs">Organizations</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link to={orgDetailPath}>{orgCrumbLabel}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Locations</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <LocationList
        contextLabel={orgQuery.data?.name}
        reportingHoursPath={`/admin/orgs/${encodeURIComponent(slug)}/reporting-hours`}
        appointmentTypesPath={`/admin/orgs/${encodeURIComponent(slug)}/appointment-types`}
        ehrLinkActionsOrgSlug={slug.length > 0 ? slug : undefined}
      />
    </div>
  )
}
