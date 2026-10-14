import { NoahPatientDetail } from '@/components/clinicalReview/NoahPatientDetail'
import { useParams } from 'react-router-dom'

export default function ClinicalReviewNoahPatientRoute() {
  const { patientSlug } = useParams()
  const slug = patientSlug != null ? decodeURIComponent(patientSlug) : undefined
  if (slug == null) return null
  return <NoahPatientDetail patientSlug={slug} />
}
