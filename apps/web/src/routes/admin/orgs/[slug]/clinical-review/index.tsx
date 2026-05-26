import { PatientList } from '@/components/clinicalReview/PatientList'
import { useOrg } from '@/hooks/useOrg'
import { useParams } from 'react-router-dom'

export default function AdminClinicalReviewRoute() {
  const { slug } = useParams()
  const orgSlug = slug != null ? decodeURIComponent(slug) : undefined
  const orgQuery = useOrg(orgSlug)

  return (
    <PatientList
      basePath={`/admin/orgs/${encodeURIComponent(orgSlug ?? '')}/clinical-review`}
      contextLabel={orgQuery.data?.name}
    />
  )
}
