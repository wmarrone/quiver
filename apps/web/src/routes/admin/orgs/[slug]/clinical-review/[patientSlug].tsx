import { PatientDetailView } from '@/components/clinicalReview/PatientDetailView'
import { useParams } from 'react-router-dom'

export default function AdminClinicalReviewPatientRoute() {
  const { slug, patientSlug } = useParams()
  const orgSlug = slug != null ? decodeURIComponent(slug) : ''
  const pSlug = patientSlug != null ? decodeURIComponent(patientSlug) : undefined
  if (pSlug == null) return null
  return (
    <PatientDetailView
      patientSlug={pSlug}
      backPath={`/admin/orgs/${encodeURIComponent(orgSlug)}/clinical-review`}
    />
  )
}
