import { useLocation, useParams } from 'react-router-dom'

/**
 * Resolves `X-Org-Context` for API calls.
 *
 * Platform operators get context from the URL when browsing `/admin/orgs/:slug/...`.
 * Customer users use their session active org (no header). To operate as another
 * customer, platform staff impersonate a user and may switch that user's Working as
 * hats; there is no global operator act-as-org control outside impersonation / URL context.
 *
 * Does **not** treat `/admin/users/:slug` or other `:slug` routes as org context.
 */
export function useOrgContext(): { xOrgContext: string | undefined } {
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
