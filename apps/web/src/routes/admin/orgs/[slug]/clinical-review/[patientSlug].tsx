import { PatientDetailView } from '@/components/clinicalReview/PatientDetailView'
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

export default function AdminClinicalReviewPatientRoute() {
  const { slug: slugParam, patientSlug: patientSlugParam } = useParams()
  const orgSlug = slugParam != null ? decodeURIComponent(slugParam) : ''
  const pSlug = patientSlugParam != null ? decodeURIComponent(patientSlugParam) : undefined
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const orgDetailPath = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const listPath = `${orgDetailPath}/clinical-review`
  const orgCrumbLabel = formatOrgNameWithEhrBinding(orgQuery.data)

  if (pSlug == null) return null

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
              <Link to={listPath}>Clinical Data Review</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Patient</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <PatientDetailView
        patientSlug={pSlug}
        backPath={listPath}
        appointmentsListPath={`${listPath}/appointments`}
        invoicesListPath={`${listPath}/invoices`}
        paymentsListPath={`${listPath}/payments`}
      />
    </div>
  )
}
