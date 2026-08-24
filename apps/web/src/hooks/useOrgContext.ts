import { useClinicalPracticeOptional } from '@/hooks/clinicalPracticeContext'
import { useLocation, useParams } from 'react-router-dom'

/**
 * Operator `/admin/orgs/:slug/...` only — drives session and admin data.
 * Customer clinical practice context must not rewrite the shell hat principal.
 */
export function useAdminOrgContext(): { xOrgContext: string | undefined } {
  const location = useLocation()
  const { slug } = useParams<{ slug?: string }>()

  const orgMatch = /^\/admin\/orgs\/([^/]+)/.exec(location.pathname)
  if (orgMatch != null) {
    const fromPath = decodeURIComponent(orgMatch[1]!)
    if (fromPath.length > 0) {
      return { xOrgContext: fromPath }
    }
  }

  if (slug != null && slug.length > 0 && location.pathname.startsWith('/admin/orgs/')) {
    return { xOrgContext: decodeURIComponent(slug) }
  }

  return { xOrgContext: undefined }
}

/**
 * Resolves `X-Org-Context` for API calls.
 *
 * - Platform operators: URL when browsing `/admin/orgs/:slug/...`
 * - Customer clinical (Clinical Review / Bullseye Viewer): portfolio practice gate
 *   (`ClinicalPracticeProvider`) — first customer use of the header; not global
 * - Everyone else: session active org (no header)
 *
 * Prefer {@link useAdminOrgContext} for session/shell so clinical practice does not
 * change the hat principal.
 */
export function useOrgContext(): { xOrgContext: string | undefined } {
  const admin = useAdminOrgContext()
  const clinical = useClinicalPracticeOptional()

  if (admin.xOrgContext != null && admin.xOrgContext.length > 0) {
    return { xOrgContext: admin.xOrgContext }
  }

  if (clinical?.customerClinicalXOrg != null && clinical.customerClinicalXOrg.length > 0) {
    return { xOrgContext: clinical.customerClinicalXOrg }
  }

  return { xOrgContext: undefined }
}
