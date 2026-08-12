import { useOrg } from '@/hooks/useOrg'
import OperationalOperatingUnitDetailRoute from '@/routes/operational/operating-units/[slug]'
import { useParams } from 'react-router-dom'

export default function AdminOrgOperatingUnitDetailRoute() {
  const { slug: orgSlugParam, unitSlug: unitSlugParam } = useParams()
  const orgSlug = orgSlugParam != null ? decodeURIComponent(orgSlugParam) : ''
  const unitSlug = unitSlugParam != null ? decodeURIComponent(unitSlugParam) : ''
  const orgQuery = useOrg(orgSlug.length > 0 ? orgSlug : undefined)
  const orgName = orgQuery.data?.name?.trim() || '—'
  const orgBase = `/admin/orgs/${encodeURIComponent(orgSlug)}`
  const listHref = `${orgBase}/operating-units`

  return (
    <OperationalOperatingUnitDetailRoute
      unitSlug={unitSlug}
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
