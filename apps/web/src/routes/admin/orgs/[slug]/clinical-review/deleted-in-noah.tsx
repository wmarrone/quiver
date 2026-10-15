import { NoahDeletedListPage } from '@/components/clinicalReview/NoahDeletedListPage'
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

export default function AdminClinicalReviewDeletedInNoahRoute() {
  const { slug: slugParam } = useParams()
  const orgSlug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const orgDetailPath = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const listBasePath = `${orgDetailPath}/clinical-review`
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
            <BreadcrumbLink asChild>
              <Link to={listBasePath}>Clinical Data Review</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Deleted in Noah</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <NoahDeletedListPage />
    </div>
  )
}
