import { useParams } from 'react-router-dom'
import { CareVisitWorkspacePage } from '@/features/careWorkspace/CareVisitWorkspacePage'

export default function ClinicalReviewVisitWorkspaceRoute() {
  const { patientSlug, visitSlug } = useParams()
  const pSlug = patientSlug != null ? decodeURIComponent(patientSlug) : undefined
  const vSlug = visitSlug != null ? decodeURIComponent(visitSlug) : undefined
  if (pSlug == null || vSlug == null) return null
  return <CareVisitWorkspacePage patientSlug={pSlug} visitSlug={vSlug} />
}
