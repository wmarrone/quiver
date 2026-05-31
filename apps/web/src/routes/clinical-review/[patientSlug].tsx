import { PatientDetailView } from '@/components/clinicalReview/PatientDetailView'
import { useParams } from 'react-router-dom'

export default function ClinicalReviewPatientRoute() {
  const { patientSlug } = useParams()
  const slug = patientSlug != null ? decodeURIComponent(patientSlug) : undefined
  if (slug == null) return null
  return <PatientDetailView patientSlug={slug} />
}
