import { useOrg } from '@/hooks/useOrg'
import OperationalLocationTagDetailRoute from '@/routes/operational/location-tags/[slug]'
import { useParams } from 'react-router-dom'
import { formatOrgNameWithEhrBinding } from '@quiver/types'

export default function AdminOrgLocationTagDetailRoute() {
  const { slug: orgSlugParam, tagSlug: tagSlugParam } = useParams()
  const orgSlug = orgSlugParam != null ? decodeURIComponent(orgSlugParam) : ''
  const tagSlug = tagSlugParam != null ? decodeURIComponent(tagSlugParam) : ''
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const orgName = formatOrgNameWithEhrBinding(orgQuery.data)
  const orgBase = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const listHref = `${orgBase}/location-tags`

  return (
    <OperationalLocationTagDetailRoute
      tagSlug={tagSlug}
      listHref={listHref}
      practiceHref={(ownerOrgSlug) => `/admin/orgs/${encodeURIComponent(ownerOrgSlug)}`}
      afterDeactivateHref={listHref}
      parentCrumbs={[
        { label: 'Organizations', href: '/admin/orgs' },
        { label: orgName, href: orgBase },
      ]}
    />
  )
}
