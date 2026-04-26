import { useParams } from 'react-router-dom'

/**
 * Platform-admin org-scoped routes live under `/admin/orgs/:slug/...` and must send
 * `X-Org-Context`. Org admins use `/users` and `/locations` with no header (session org).
 */
export function useOrgContext(): { xOrgContext: string | undefined } {
  const { slug } = useParams<{ slug?: string }>()
  if (slug == null || slug.length === 0) {
    return { xOrgContext: undefined }
  }
  return { xOrgContext: decodeURIComponent(slug) }
}
