import { NoahPatientDetail } from '@/components/clinicalReview/NoahPatientDetail'
import { useOrg } from '@/hooks/useOrg'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Link, useParams } from 'react-router-dom'

export default function AdminClinicalReviewNoahPatientRoute() {
  const { slug: slugParam, patientSlug: patientSlugParam } = useParams()
  const orgSlug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const patientSlug = patientSlugParam != null ? decodeURIComponent(patientSlugParam) : undefined
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const orgDetailPath = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const listBasePath = `${orgDetailPath}/clinical-review`
  const orgCrumbLabel = formatOrgNameWithEhrBinding(orgQuery.data)
  if (patientSlug == null) return null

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
              <Link to={`${listBasePath}/noah`}>Noah</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Patient</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <NoahPatientDetail patientSlug={patientSlug} basePath={listBasePath} />
    </div>
  )
}
