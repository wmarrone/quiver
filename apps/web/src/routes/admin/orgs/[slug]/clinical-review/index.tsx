import { PatientList } from '@/components/clinicalReview/PatientList'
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

export default function AdminClinicalReviewRoute() {
  const { slug: slugParam } = useParams()
  const orgSlug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const orgDetailPath = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const orgCrumbLabel = formatOrgNameWithEhrBinding(orgQuery.data)
  const listBasePath = `${orgDetailPath}/clinical-review`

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
            <BreadcrumbPage>Clinical Data Review</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PatientList
        basePath={listBasePath}
        contextLabel={orgQuery.data?.name}
        bullseyeBasePath={`/admin/orgs/${encodeURIComponent(orgSlug)}/bullseye`}
      />
    </div>
  )
}
