import { PresenterView } from '@/features/presenter'
import { useParams } from 'react-router-dom'

export default function ClinicalReviewPresentRoute() {
  const { patientSlug } = useParams()
  const slug = patientSlug != null ? decodeURIComponent(patientSlug) : undefined
  if (slug == null) return null
  return <PresenterView patientSlug={slug} />
}
